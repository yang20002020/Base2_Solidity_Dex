import { loadFixture } from "@nomicfoundation/hardhat-toolbox-viem/network-helpers";
import { expect } from "chai";
import hre from "hardhat";
import { TickMath, encodeSqrtRatioX96 } from "@uniswap/v3-sdk";

describe("PositionManager", function () {
  async function deployFixture() {
    // 初始化一个池子，价格上限是 40000，下限是 1，初始化价格是 10000，费率是 0.3%
    const poolManager = await hre.viem.deployContract("PoolManager");
    const tokenA = await hre.viem.deployContract("TestToken");
    const tokenB = await hre.viem.deployContract("TestToken");
    // 根据合约地址排序，地址小的作为 token0
    const token0 = tokenA.address < tokenB.address ? tokenA : tokenB;
    const token1 = tokenA.address < tokenB.address ? tokenB : tokenA;
    // 根据价格 1 计算对应的 Tick 下限
    const tickLower = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(1, 1));
    // 根据价格 40000 计算对应的 Tick 上限
    const tickUpper = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(40000, 1));
    // 交易手续费率：3000 ， 0.3%
    const fee = 3000;
    // 获取第一个测试钱包客户端
    const [owner] = await hre.viem.getWalletClients();
    // 获取这个钱包的区块链地址
    const [sender] = await owner.getAddresses();
    // 创建并初始化一个 token0-token1 交易池
    //     token0 + token1
    //       ↓
    // 创建 Pool
    //       ↓
    // 价格范围：1 ～ 40000
    //       ↓
    // 手续费：0.3%
    //       ↓
    // 初始价格：10000      
    await poolManager.write.createAndInitializePoolIfNecessary([
      {
        token0: token0.address,
        token1: token1.address,
        tickLower: tickLower,
        tickUpper: tickUpper,
        fee,
        sqrtPriceX96: BigInt(encodeSqrtRatioX96(10000, 1).toString()),
      },
    ]);
    // 读取 PoolManager 合约刚才触发的 PoolCreated 事件
    const createEvents = await poolManager.getEvents.PoolCreated();
    // 从 PoolCreated 事件中取出刚创建的 Pool 地址
    const poolAddress: `0x${string}` = createEvents[0].args.pool || "0x";
    // 根据刚才拿到的 poolAddress，连接到这个已经部署好的 Pool 合约。
    const pool = await hre.viem.getContractAt("Pool" as string, poolAddress);
    // 部署一个 PositionManager 合约，并把 PoolManager 的地址传给它
    const manager = await hre.viem.deployContract("PositionManager", [
      poolManager.address,
    ]);
    // 获取一个“只读型”的区块链客户端，用来读取区块链上的数据
    const publicClient = await hre.viem.getPublicClient();
    return {
      token0,
      token1,
      manager,
      publicClient,
      poolManager,
      sender,
      pool,
    };
  }

  it("mint && burn && collect", async function () {
    const { manager, sender, token0, token1, pool } = await loadFixture(
      deployFixture
    );

    // 先给 sender 打钱
    const initBalanceValue = 1000n * 10n ** 18n;
    await token0.write.mint([sender, initBalanceValue]);
    await token1.write.mint([sender, initBalanceValue]);

    // sender approve manager
    // 让 sender 授权 PositionManager 合约，最多可以从 sender 账户转走 initBalanceValue 数量的 token0。
    // approve 只是授权，并没有真正把 token0 转给 PositionManager。
    await token0.write.approve([manager.address, initBalanceValue]);
    await token1.write.approve([manager.address, initBalanceValue]);

    // mint
    //  sender
    //   │
    //   │ 提供 token0 + token1
    //   ↓
    // PositionManager.mint()
    //   │
    //   ↓
    // Pool 增加流动性
    //   │
    //   ↓
    // sender 获得一个 LP 头寸 NFT
    // NFT 就是 Non-Fungible Token（非同质化代币）
    // 一个 NFT 就像区块链上的“唯一凭证/编号”。
    //     这个 NFT 的作用是：
    // 证明“这个具体的 LP 头寸属于谁”。
    //     LP 头寸 = 一份具体的流动性仓位
    // NFT = 这份仓位的“所有权凭证”
    await manager.write.mint([
      {
        token0: token0.address,
        token1: token1.address,
       // 使用第 0 个池子/头寸配置
        index: 0,
         // NFT 头寸的持有人
        recipient: sender,
        // sender 最多愿意拿出 1000 token0 + 1000 token1 来添加流动性。
         // sender最多愿意提供 1000 个 token0
        amount0Desired: 1000n * 10n ** 18n,
        // sender最多愿意提供 1000 个 token1
        amount1Desired: 1000n * 10n ** 18n,
         // 截止时间：当前时间 + 3 秒
        deadline: BigInt(Date.now() + 3000),
      },
    ]);
    //     当前价格 = 10000
    // 价格范围 = 1 ~ 40000
    //         ↓
    // sqrtPriceX96
    //         ↓
    // 价格区间对应的 sqrtPrice
    //         ↓
    // 根据 1000 token0 + 1000 token1
    //         ↓
    // 分别计算这两种 token 能支持多少 liquidity
    //         ↓
    // 取较小的 liquidity
    //         ↓
    // 这个 liquidity 决定实际需要多少 token0
    //         ↓
    // 50,503,420,358,160,805
    // 计算sqrtPriceX96 是为了得到liquidity；根据liquidity得到  实际需要的 token0
    // initBalanceValue减去  流动性中实际需要的 token0  =999949496579641839195n 
    // 50,503,420,358,160,805 就是这次 mint 创建 LP 流动性实际消耗的 token0 数量
    // 但严格来说，liquidity 本身不是 token0 数量
    //   liquidity
    //     ↓
    // 决定需要多少 token0 + token1
    //     ↓
    // 实际扣除 token0 = 0.050503420358160805
    // mint 成功，检查余额
    expect(await token0.read.balanceOf([sender])).to.equal(
      999949496579641839195n
    );
    //  检查 Pool 合约里实际收到的 token0 是否等于 50,503,420,358,160,805
    // sender
    //   │
    //   │ mint 创建流动性
    //   │
    //   │ 实际转出 50,503,420,358,160,805 token0
    //   ↓
    // Pool
    //   │
    //   └── balanceOf(pool.address)
    //        = 50,503,420,358,160,805

    // 创建流动性liquidity消耗的token0等于池子里的token0的数量
    //  创建 LP 流动性实际消耗的 token0
    //         =
    // Pool 因这次 mint 收到的 token0
    
    // “liquidity” ≠ token0 数量。
    //     liquidity
    //    ↓
    // 决定需要多少 token0 + token1
    //    ↓
    // 实际需要 token0
    //    ↓
    // 转入 Pool
    expect(await token0.read.balanceOf([pool.address])).to.equal(
      50503420358160805n
    );

    // sender 收到了 NFT
    // manager.read.ownerOf([1n])   根据 NFT 的编号（tokenId），查询这个 NFT 当前属于哪个区块链地址
    expect(await manager.read.ownerOf([1n])).to.equal(sender);

    // burn
    // 销毁编号为 1 的 LP 头寸 NFT，同时将这份头寸中的流动性移除。
    await manager.write.burn([1n]);
    // collet
    // 从 PositionManager 中提取编号为 1 的 LP 头寸已经累计、可以领取的 token0 和 token1，并转给 sender。
    await manager.write.collect([1n, sender]);

    // 检查余额，因为取整的问题，所以可能会有一点损耗
    //     token0 余额变化
    // Mint 前

    // 1000

    // Mint 扣除

    // -0.050503420358160805

    // Mint 后

    // 999.949496579641839195

    // collect 退回

    // +0.050503420358160804


    // 最终余额
    // 999.999999999999999999
    //     为什么退回来之后少了 1 wei？
    // 因为 Solidity 的整数运算存在精度截断。
    expect(await token0.read.balanceOf([sender])).to.equal(
      999999999999999999999n
    );
  });
  // 这段测试代码的核心目的，是验证 Uniswap V3 风格的流动性池中，LP 提供流动性后，经过 Swap 交易产生手续费，再通过 Burn + Collect 提取流动性和手续费，最终 LP 能拿回多少 Token。
  // 这段代码实际上在验证三个东西：
  // 1. LP 提供了两笔流动性。
  // 2. 交易者通过 Swap 进行交易，产生手续费。
  // 3. LP 分别 Burn、Collect 两个 NFT 头寸，验证手续费和本金是否正确返还
  //   头寸（Position），简单来说就是：你在某个金融市场中持有的一份投资仓位或资产配置。

  // 在 Uniswap V3 中，头寸特指 LP 提供的一笔流动性。
  it("collet with fee", async function () {
    // 1. 初始化环境
    const { pool, token0, token1, manager, sender } = await loadFixture(
      deployFixture
    );
    // 2. 给 LP 账户铸造 Token
    const initBalanceValue = 100000000000n * 10n ** 18n;
    await token0.write.mint([sender, initBalanceValue]);
    await token1.write.mint([sender, initBalanceValue]);

    // sender approve manager
    // 授权 Manager 使用 Token
    // LP 账户虽然拥有 Token，但是 Manager 合约不能直接拿走 LP 的 Token。
    // 因此需要授权：   
    //     ERC20 的 approve 有两个角色：
    // ● msg.sender：授权人，也就是 LP。
    // ● spender：被授权人，也就是 Manager。
    await token0.write.approve([manager.address, initBalanceValue]);
    await token1.write.approve([manager.address, initBalanceValue]);

    // mint 多一些流动性，确保交易可以完全完成
    await manager.write.mint([
      {
        token0: token0.address,
        token1: token1.address,
        index: 0,
        recipient: sender,
        amount0Desired: initBalanceValue - 1000n * 10n ** 18n,
        amount1Desired: initBalanceValue - 1000n * 10n ** 18n,
        deadline: BigInt(Date.now() + 3000),
      },
    ]);

    // mint anthor 1000
    await manager.write.mint([
      {
        token0: token0.address,
        token1: token1.address,
        index: 0,
        recipient: sender,
        amount0Desired: 1000n * 10n ** 18n,
        amount1Desired: 1000n * 10n ** 18n,
        deadline: BigInt(Date.now() + 3000),
      },
    ]);

    // 通过 TestSwap 合约交易
    const testSwap = await hre.viem.deployContract("TestSwap");
    const minPrice = 1000;
    const minSqrtPriceX96: bigint = BigInt(
      encodeSqrtRatioX96(minPrice, 1).toString()
    );

    // 给 testSwap 合约中打入 token0 用于交易
    await token0.write.mint([testSwap.address, 300n * 10n ** 18n]);

    await testSwap.write.testSwap([
      testSwap.address,
      100n * 10n ** 18n,
      minSqrtPriceX96,
      pool.address,
      token0.address,
      token1.address,
    ]);

    // 提取流动性，调用 burn 方法
    await manager.write.burn([1n]);
    await manager.write.burn([2n]);
    // 查看当前 token 数量
    expect(await token0.read.balanceOf([sender])).to.equal(
      99994949657964183919574228499n
    );

    // 提取 token
    await manager.write.collect([1n, sender]);
    // 判断 token 是否返回给 testLP，并且大于原来的数量，因为收到了手续费，并且有交易换入了 token0
    // 初始的 token0 是 const initBalanceValue = 100000000000n * 10n ** 18n;
    expect(await token0.read.balanceOf([sender])).to.equal(
      100000000099949495579641839194n
    );

    await manager.write.collect([2n, sender]);
    expect(await token0.read.balanceOf([sender])).to.equal(
      100000000099999999999999999997n
    );
  });
});
