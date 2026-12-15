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
    // 第一次 Mint
    //     这里分别提供：
    // - Token0：99999999000 枚
    // - Token1：99999999000 枚
    // 注意，实际消耗量不一定等于 Desired 数量。

    // amount0Desired 和 amount1Desired 表示最大愿意投入的数量，实际数量由当前价格、Tick 区间和流动性计算决定。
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
    // 第二次 Mint
    // 再提供各 1000 Token。
    //     为什么要分两次？

    // 因为这会创建两个独立的 LP 头寸。
    // LP 头寸 NFT
    // NFT ID = 1

    // 第一次 Mint

    // 头寸 1


    // NFT ID = 2

    // 第二次 Mint

    // 头寸 2

    // 两个 NFT 分别记录各自的流动性、手续费增长情况和待领取 Token。

    // 注意：这里假设 Manager 每次 Mint 成功后按顺序分配 NFT ID 1 和 2。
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
    // 1. 部署 TestSwap
    const testSwap = await hre.viem.deployContract("TestSwap");
    const minPrice = 1000;
    // 2. 设置最低价格
    //     这里将价格 1000 转换成 Uniswap 使用的平方根价格格式：
    //    sqrt{1000}\times 2^{96}
    // 为什么？
    // 因为 Uniswap V3 内部不是直接使用普通价格，而是使用：
    // sqrtPriceX96=\sqrt{P}\times 2^{96}
    // 其中 P是 Token1 / Token0 的价格。
    const minSqrtPriceX96: bigint = BigInt(
      encodeSqrtRatioX96(minPrice, 1).toString()
    );

    // 给 testSwap 合约中打入 token0 用于交易
    // 3. 给 TestSwap 准备资金 
    //   给 TestSwap 合约 300 个 Token0。
    await token0.write.mint([testSwap.address, 300n * 10n ** 18n]);
    // 4. 执行交易  
    //     参数	含义
    // testSwap.address	交易相关的账户
    // 100 Token0	输入交易数量
    // minSqrtPriceX96	价格限制
    // pool.address	交易池
    // token0.address	输入 Token
    // token1.address	输出 Token
    // 也就是说：
    // TestSwap
    //    |
    //    | 输入 100 Token0
    //    v
    // Pool
    //    |
    //    | 输出 Token1
    //    v
    // TestSwap
    // 因为 Pool 设置了手续费率，所以这次 Swap 会产生手续费。

    // 注意：手续费并不是直接转到 LP 的钱包里，而是先记录在 Pool 的手续费累计机制中。

    // 之后 LP 才能通过 Burn 和 Collect 领取。
    await testSwap.write.testSwap([
      testSwap.address,
      100n * 10n ** 18n,
      minSqrtPriceX96,
      pool.address,
      token0.address,
      token1.address,
    ]);

    // 提取流动性，调用 burn 方法
    // 五、第四阶段：Burn，销毁流动性
    //     这两行分别处理两个 NFT 头寸。

    // 这里要区分两个概念：
    // 操作	含义
    // Mint	增加流动性，创建 LP 头寸
    // Burn	减少流动性，计算并记录可提取的 Token
    // Collect	真正把 Token 转回 LP 钱包

    // 特别注意：

    // Burn 不等于 Collect。

    // Burn 主要负责减少流动性，并将对应的本金及手续费结算到头寸可领取余额中。

    // Collect 才是把钱真正转出去。
    await manager.write.burn([1n]);
    await manager.write.burn([2n]);
    // sender 的意思是：发送者、发起交易的人。
    // 查看当前 token 数量
    // Burn 后第一次查看余额  LP 的 Token0 余额
    expect(await token0.read.balanceOf([sender])).to.equal(
      99994949657964183919574228499n
    );

    // 提取 token
    //     collect(1)：提取第一个头寸的 Token 和手续费    sender 的意思是：发送者、发起交易的人。
    await manager.write.collect([1n, sender]);
    // 判断 token 是否返回给 testLP，并且大于原来的数量，因为收到了手续费，并且有交易换入了 token0
    // 初始的 token0 是 const initBalanceValue = 100000000000n * 10n ** 18n;
    expect(await token0.read.balanceOf([sender])).to.equal(
      100000000099949495579641839194n
    );
    // collect(2)：提取第二个头寸的 Token 和手续费
    await manager.write.collect([2n, sender]);  //  sender 的意思是：发送者、发起交易的人。
    expect(await token0.read.balanceOf([sender])).to.equal(
      100000000099999999999999999997n
    );
  });
});
