import { expect } from "chai";
import { viem } from "hardhat";
import hre from "hardhat";
import { encodeSqrtRatioX96, TickMath } from "@uniswap/v3-sdk";

describe("SwapRouter", function () {
  async function deployFixture() {
    // 部署两个测试代币
    const tokenA = await hre.viem.deployContract("TestToken");
    const tokenB = await hre.viem.deployContract("TestToken");
    const token0 = tokenA.address < tokenB.address ? tokenA : tokenB;
    const token1 = tokenA.address < tokenB.address ? tokenB : tokenA;

    // 部署一个 PoolManager 合约
    const poolManager = await viem.deployContract("PoolManager");

    // 初始化池子的价格上下限
    const tickLower = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(1, 1));
    const tickUpper = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(40000, 1));
    const sqrtPriceX96 = BigInt(encodeSqrtRatioX96(10000, 1).toString());

    // 建立池子，同样的 token0 和 token1，两种不同的费率
    // 创建两个不同手续费的交易池
    await poolManager.write.createAndInitializePoolIfNecessary([
      {
        token0: token0.address,
        token1: token1.address,
        tickLower: tickLower,
        tickUpper: tickUpper,
        fee: 3000,
        sqrtPriceX96,
      },
    ]);

    await poolManager.write.createAndInitializePoolIfNecessary([
      {
        token0: token0.address,
        token1: token1.address,
        tickLower: tickLower,
        tickUpper: tickUpper,
        fee: 10000,
        sqrtPriceX96,
      },
    ]);

    // 拿到 PoolManager 合约的地址，部署 SwapRouter 合约
    const swapRouter = await viem.deployContract("SwapRouter", [
      poolManager.address,
    ]);



    // 6. 注入流动性

     // 两个池子分别注入 50000 单位流动性
    // 部署一个 LP 测试合约
    const testLP = await viem.deployContract("TestLP");
    // 给 testLP 发 token
    const initBalanceValue = 1000000000000n * 10n ** 18n;
    await token0.write.mint([testLP.address, initBalanceValue]);
    await token1.write.mint([testLP.address, initBalanceValue]);
    // 给池子1注入流动性
    // 获取池子1的地址
    const pool1Address = await poolManager.read.getPool([
      token0.address,
      token1.address,
      0,
    ]);
    // 给池子1注入流动性
    // 授权 pool1Address（交易池合约）使用当前账户的 token0，最多可以使用 initBalanceValue 数量。
    //     两个参数：
    // - pool1Address：被授权的合约地址。
    // - initBalanceValue：授权额度。   注意：approve 只是授权，不代表代币已经转走。
    await token0.write.approve([pool1Address, initBalanceValue]);
    await token1.write.approve([pool1Address, initBalanceValue]);
    // 两个池子分别注入 50000 单位流动性
    await testLP.write.mint([
      testLP.address,
      50000n * 10n ** 18n,
      pool1Address,
      token0.address,
      token1.address,
    ]);

    // 给池子2注入流动性
    // 获取池子2的地址
    const pool2Address = await poolManager.read.getPool([
      token0.address,
      token1.address,
      1,
    ]);
    // 给池子2注入流动性
    await token0.write.approve([pool2Address, initBalanceValue]);
    await token1.write.approve([pool2Address, initBalanceValue]);
    // 调用 TestLP 合约的 mint 方法，向 pool2Address 对应的交易池注入流动性，并铸造 LP 头寸。
    await testLP.write.mint([
      testLP.address,
      50000n * 10n ** 18n,
      pool2Address,
      token0.address,
      token1.address,
    ]);
    // - owner：钱包客户端对象。
    // - sender：钱包对应的账户地址。
    const [owner] = await hre.viem.getWalletClients();
    const [sender] = await owner.getAddresses();

    // 7. 获取交易账户
    // 返回 swapRouter、token0、token1、sender
    return {
      swapRouter,
      token0,
      token1,
      sender,
    };
  }

  // 业务场景：我有 10 个 token0，想知道能换多少 token1。
  it("exactInput", async function () {
    const { swapRouter, token0, token1, sender } = await deployFixture();
    await token0.write.mint([sender, 1000000000000n * 10n ** 18n]);
    await token0.write.approve([swapRouter.address, 100n * 10n ** 18n]);
  //   参数	含义
  // tokenIn	输入代币 token0
  // tokenOut	输出代币 token1
  // amountIn	输入 10 个 token0
  // amountOutMinimum	最低接收数量，0 表示不设置最低限制
  // indexPath	使用哪些交易池
  // sqrtPriceLimitX96	价格限制
  // recipient	接收代币的账户
  // deadline	交易截止时间
    await swapRouter.write.exactInput([
      {
        tokenIn: token0.address,
        tokenOut: token1.address,
        amountIn: 10n * 10n ** 18n,
        amountOutMinimum: 0n,
        indexPath: [0, 1],
        sqrtPriceLimitX96: BigInt(encodeSqrtRatioX96(100, 1).toString()),
        recipient: sender,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 1000),
      },
    ]);

    // 检查收到的 tokenOut 数量
    const token1Amount = await token1.read.balanceOf([sender]);
    expect(token1Amount).to.equal(97750848089103280585132n); // 大概是 97760 * 10 ** 18，按照 10000 的价格
  });
  // 输入固定数量的代币，计算能换出多少代币。
  // 验证用户支付一定数量的 token0 后，能否准确获得指定的 10 个 token1，并检查实际花费是否正确。
  it("exactOutput", async function () {
  //     - swapRouter：交易路由器。
  // - token0：输入代币。
  // - token1：输出代币。
  // - sender：用户账户地址。
    const { swapRouter, token0, token1, sender } = await deployFixture();
    await token0.write.mint([sender, 1000000000000n * 10n ** 18n]);
    // 授权 SwapRouter 最多使用 100 个 token0。
    await token0.write.approve([swapRouter.address, 100n * 10n ** 18n]);
    // 指定想获得的代币数量，让路由器自动计算需要支付多少输入代币。
    await swapRouter.write.exactOutput([
      {
        // 指定输入代币为 token0。
        tokenIn: token0.address,
        // 指定输出代币为 token1。
        tokenOut: token1.address,
       // 目标获得 10 个 token1（18 位精度）。
        amountOut: 10n * 10n ** 18n,
        // 最多允许花费 10 个 token0。
        amountInMaximum: 10n * 10n ** 18n,
        // 指定使用索引为 0 和 1 的交易池。
        indexPath: [0, 1],
        sqrtPriceLimitX96: BigInt(encodeSqrtRatioX96(100, 1).toString()),
        // 指定交易获得的 token1 发送给用户 sender。
        recipient: sender,
        // 设置交易截止时间为当前时间之后 1000 秒。
        deadline: BigInt(Math.floor(Date.now() / 1000) + 1000),
      },
    ]);

    // 查询交易完成后，用户 sender 剩余的 token0 余额。
    const token0Amount = await token0.read.balanceOf([sender]);
    // 用初始余额减去用户 sender 的余额，得到实际支出的 token0。
    expect(1000000000000n * 10n ** 18n - token0Amount).to.equal(
      1003011033103311n
    );
    // 检查收到的 tokenOut 数量
    const token1Amount = await token1.read.balanceOf([sender]);
    // 验证用户实际收到 10 个 token1。
    expect(token1Amount).to.equal(10000000000000000000n);
  });

    //   exactInput	真正执行交易，花 10 个 token0 换 token1
    // quoteExactInput	只模拟计算，看看 10 个 token0 能换多少 token1
    // 模拟用 10 个 token0 兑换 token1，但不真正执行交易，只计算能够得到多少 token1。
  it("quoteExactInput", async function () {
    const { swapRouter, token0, token1 } = await deployFixture();

    const data = await swapRouter.simulate.quoteExactInput([
      {
        tokenIn: token0.address,
        tokenOut: token1.address,
        amountIn: 10n * 10n ** 18n,
        indexPath: [0, 1],
        sqrtPriceLimitX96: BigInt(encodeSqrtRatioX96(100, 1).toString()),
      },
    ]);

    //     因为 Uniswap V3 不是简单按照固定价格兑换。

    // 实际计算会受到几个因素影响：
    // 1. 手续费：两个交易池分别设置了 0.3% 和 1% 的手续费。
    // 2. 价格变化：兑换过程中，池子的 token 储备发生变化，价格也会变化。
    // 3. 流动性：池子的流动性决定了交易对价格的影响程度。    流动性越大，同样金额的交易对价格影响越小；流动性越小，价格变化越明显。
    // 所以实际兑换数量会低于理论数量。
    expect(data.result).to.equal(97750848089103280585132n); // 10 个 token0 按照 10000 的价格大概可以换 97750 token1
  });
// 模拟购买 10000 个 token1，计算需要支付多少 token0，但不真正执行交易。
  it("quoteExactOutput", async function () {
    const { swapRouter, token0, token1 } = await deployFixture();

    const data = await swapRouter.simulate.quoteExactOutput([
      {
        tokenIn: token0.address,
        tokenOut: token1.address,
        amountOut: 10000n * 10n ** 18n,
        indexPath: [0, 1],
        sqrtPriceLimitX96: BigInt(encodeSqrtRatioX96(100, 1).toString()),
      },
    ]);

    expect(data.result).to.equal(1005019065211667067n); // 价格是 10000 大概需要 1 * 10n ** 18n token0，还有一些手续费
  });
});
