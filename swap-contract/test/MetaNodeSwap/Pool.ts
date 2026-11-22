import { loadFixture } from "@nomicfoundation/hardhat-toolbox-viem/network-helpers";
import { expect } from "chai";
import hre from "hardhat";
import { TickMath, encodeSqrtRatioX96 } from "@uniswap/v3-sdk";

describe("Pool", function () {
  // deployFixture()：先把交易池搭起来
  //  Factory
  //   ↓
  // 创建两个 Token
  //   ↓
  // 确定 token0 < token1
  //   ↓
  // 创建 Pool
  //   ↓
  // 初始化价格 = 10000
  //   ↓
  // 得到一个可以交易的 Pool
  async function deployFixture() {
    // 初始化一个池子，价格上限是 40000，下限是 1，初始化价格是 10000，费率是 0.3%
    const factory = await hre.viem.deployContract("Factory");
    const tokenA = await hre.viem.deployContract("TestToken");
    const tokenB = await hre.viem.deployContract("TestToken");
    const token0 = tokenA.address < tokenB.address ? tokenA : tokenB;
    const token1 = tokenA.address < tokenB.address ? tokenB : tokenA;
    const tickLower = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(1, 1));
    const tickUpper = TickMath.getTickAtSqrtRatio(encodeSqrtRatioX96(40000, 1));
    // 以 1,000,000 为基底的手续费费率，Uniswap v3 前端界面支持四种手续费费率（0.01%，0.05%、0.30%、1.00%），对于一般的交易对推荐 0.30%，fee 取值即 3000；
    const fee = 3000;
    const publicClient = await hre.viem.getPublicClient();
    await factory.write.createPool([
      token0.address,
      token1.address,
      tickLower,
      tickUpper,
      fee,
    ]);
    // 从 Factory 合约中读取 PoolCreated 事件
    const createEvents = await factory.getEvents.PoolCreated();
    //createEvents[0]  第一条创建池子的事件
    // createEvents[0].args.pool，从这条事件里取出 pool 参数，也就是 Pool 合约地址
    // || "0x"，如果 pool 没有值，就使用 "0x" 作为默认值。
    const poolAddress: `0x${string}` = createEvents[0].args.pool || "0x";
    // 根据 Pool 合约的 ABI + poolAddress，获取这个已经部署好的 Pool 合约实例
    // "Pool" as string，指定要使用的合约类型，也就是 Pool 合约
    // poolAddress 指定这个 Pool 合约实际部署在哪个地址
    // Pool 合约
    // getContractAt() = 拿着“合约类型 + 合约地址”，把已经部署在链上的那个合约接进来操作。
    const pool = await hre.viem.getContractAt("Pool" as string, poolAddress);

    // 计算一个初始化的价格，按照 1 个 token0 换 10000 个 token1 来算，其实就是 10000
    const sqrtPriceX96 = encodeSqrtRatioX96(10000, 1);
    await pool.write.initialize([sqrtPriceX96]);
    // deployFixture() 最后把前面创建好的这一整套测试环境，打包成一个对象返回出去
    return {
      token0,
      token1,
      factory,
      pool,
      publicClient,
      tickLower,
      tickUpper,
      fee,
      sqrtPriceX96: BigInt(sqrtPriceX96.toString()),
    };
  }

  it("pool info", async function () {
   // 加载 deployFixture 创建好的测试环境
   // 从返回对象中取出 Pool、两个 Token、Tick 范围、手续费和初始化价格
   //  这里不要求个数和顺序一致。因为这不是按位置接收返回值，而是在对一个 对象进行解构。
    //    你的 deployFixture() 返回的是：
    // return {
    //   token0,
    //   token1,
    //   factory,
    //   pool,
    //   publicClient,
    //   tickLower,
    //   tickUpper,
    //   fee,
    //   sqrtPriceX96
    // };

    // 而这里：
    // const {
    //   pool,
    //   token0,
    //   token1,
    //   tickLower,
    //   tickUpper,
    //   fee,
    //   sqrtPriceX96
    // } = await loadFixture(deployFixture);
    // 是根据 属性名 找值。
    const { pool, token0, token1, tickLower, tickUpper, fee, sqrtPriceX96 } =
      await loadFixture(deployFixture);
    // as 是 TypeScript 的类型断言（type assertion）
    // ((await pool.read.token0()) as string)
    // 意思是：
    // 告诉 TypeScript：我认为 pool.read.token0() 返回的这个值是一个 string。

    //     await pool.read.token0()
    // 调用 Pool 合约的 token0()，读取链上保存的 token0 地址。
    // 然后：
    // (await pool.read.token0()) as string
    // 这里的：
    // as string
    // 就是告诉 TypeScript：
    // “把这个值按照 string 类型来理解。”
    // 注意：它不会真的把数据转换成字符串。
    // 这点非常重要。

    //     ((await pool.read.token0()) as string).toLocaleLowerCase()
    // 就是：
    // 读取 token0 地址
    //       ↓
    // 告诉 TypeScript：它是 string
    //       ↓
    // 转换成小写

    //     as string 和真正的转换不一样
    // 例如：
    // const value = 123 as string;

    // 这只是类型上告诉 TypeScript它是 string，实际上 value 还是数字 123。

    // 真正的转换是：
    // String(123)

    // 结果才是真正的字符串 "123"。

    //     所以你这段代码里的：
    // as string

    // 主要是为了帮助 TypeScript 理解类型，让后面的 .toLocaleLowerCase() 可以正常使用。

    // 一句话记住：
    // as 类型 = TypeScript 类型断言：“把这个值当成这个类型来看”。
    //     这里的 await 可以简单理解成：
    // 等待这次“读取区块链数据”的操作完成，拿到结果以后，再继续执行下面的代码。
    expect(((await pool.read.token0()) as string).toLocaleLowerCase()).to.equal(
      token0.address
    );
    expect(((await pool.read.token1()) as string).toLocaleLowerCase()).to.equal(
      token1.address
    );
    expect(await pool.read.tickLower()).to.equal(tickLower);
    expect(await pool.read.tickUpper()).to.equal(tickUpper);
    expect(await pool.read.fee()).to.equal(fee);
    expect(await pool.read.sqrtPriceX96()).to.equal(sqrtPriceX96);
  });

  it("mint and burn and collect", async function () {
    const { pool, token0, token1, sqrtPriceX96 } = await loadFixture(
      deployFixture
    );
    // 部署一个名为 TestLP 的智能合约，并把部署后的合约实例保存到 testLP 变量中。
    const testLP = await hre.viem.deployContract("TestLP");
    // 1000n：数字 1000，n 表示这是 JavaScript 的 BigInt 类型，用于表示大整数。
    // 10n ** 18n：10 的 18 次方
    //     为什么要乘以 10 的 18 次方？
    // 因为以太坊 ERC-20 Token 通常采用 18 位小数精度。

    // 例如：
    // 人类看到的数量	合约内部存储的数量
    // 1 Token	\(10^{18}\)
    // 10 Token	\(10^{19}\)
    const initBalanceValue = 1000n * 10n ** 18n;
    // 调用 token0 合约的 mint() 方法，给 testLP 合约铸造并分配 1000 个 token0。
    // 凭空铸造 initBalanceValue 数量的 token0，给 testLP
    //  token0.write.mint    它解决的是：
    // “我得先有 Token，才能拿这些 Token 去提供流动性。”
    await token0.write.mint([testLP.address, initBalanceValue]);
    await token1.write.mint([testLP.address, initBalanceValue]);

    // 调用 TestLP 合约的 mint() 方法，让 testLP 向 pool 提供 20,000,000 份流动性
    // 让 TestLP 使用自己持有的 token0 和 token1，向指定的 Pool 增加 20,000,000 份流动性
    // mint 20000000 份流动性  mint 通常就是“铸造”
    //     为什么需要传入 token0.address？
    // 因为 TestLP 合约需要知道：
    // 1. 要使用哪一种 token0？
    // 2. 要使用哪一种 token1？
    // 3. 应该从哪里转出这两种 Token？
    // 4. 应该向哪个 Pool 提供流动性？
    // 把两个 Token 合约的地址作为参数告诉 TestLP，让 TestLP 知道应该操作哪两个 Token。
    //     TestLP 要给这个 Pool 增加流动性，就必须知道：
    // 我要提供的是哪两个 Token？
    await testLP.write.mint([
      testLP.address,
      20000000n,
      pool.address,
      token0.address,
      token1.address,
    ]);

    // Pool 里面的 token0 数量，是否等于 TestLP 原来拥有的 token0 数量减去现在 TestLP 剩余的 token0 数量
    //  await token0.read.balanceOf([pool.address])
    // 读取：
    // Pool 现在有多少 token0。
    // await token0.read.balanceOf([testLP.address])
    // 读取：
    // TestLP 现在还剩多少 token0。
    expect(await token0.read.balanceOf([pool.address])).to.equal(
      initBalanceValue - (await token0.read.balanceOf([testLP.address]))
    );
    expect(await token1.read.balanceOf([pool.address])).to.equal(
      initBalanceValue - (await token1.read.balanceOf([testLP.address]))
    );
    // 读取 Pool 合约中，属于 testLP.address 这个地址的流动性头寸（Position）信息
    //     你可以把**流动性头寸（Liquidity Position）**理解成：
    // 某个用户在一个交易池里投入了多少流动性，以及由此产生了多少手续费收益。

    // 它本质上就是用户在 Uniswap V3 交易池中的一份流动性记录。
    // 1. 举个例子
    // 假设有一个 ETH/USDT 交易池。

    // 你作为 LP（流动性提供者）：
    // - 投入一定数量的 ETH。
    // - 投入一定数量的 USDT。
    // - 向交易池提供流动性。
    // 那么 Pool 就需要记录：
    // 用户 A 的流动性头寸
    // │
    // ├── 提供了多少流动性（Liquidity）
    // │
    // ├── 已记录的手续费增长情况
    // │
    // ├── 已计算但尚未领取的手续费
    // │
    // └── 其他手续费计算数据
    // 这份记录就是你的 Position（头寸）
    const position = await pool.read.positions([testLP.address]);
    // deep.equal 就是深度比较，检查数组或对象内部的数据是否完全一致。
    // 检查 Pool 合约中，testLP 的流动性头寸数据，是否与预期的五个数值完全一致。
    // 五个数值分别代表什么？
    //     [
    //       20000000n, // liquidity：流动性数量
    //       0n,        // feeGrowthInside0LastX128：token0 手续费增长记录
    //       0n,        // feeGrowthInside1LastX128：token1 手续费增长记录
    //       0n,        // tokensOwed0：待领取的 token0
    //       0n         // tokensOwed1：待领取的 token1
    //     ]
    expect(position).to.deep.equal([20000000n, 0n, 0n, 0n, 0n]);
    // 读取 Pool 交易池当前的总流动性，并检查它是否等于 20,000,000。
    expect(await pool.read.liquidity()).to.equal(20000000n);

    // 继续 mint 50000
    // 调用 TestLP 合约的 mint() 方法，让 testLP 向 pool 提供  50000份流动性
    await testLP.write.mint([
      testLP.address,
      50000n,
      pool.address,
      token0.address,
      token1.address,
    ]);
    expect(await pool.read.liquidity()).to.equal(20050000n);
    expect(await token0.read.balanceOf([pool.address])).to.equal(
      //initBalanceValue  给 testLP 合约铸造并分配 1000 个 token0
      initBalanceValue - (await token0.read.balanceOf([testLP.address]))
    );
    expect(await token1.read.balanceOf([pool.address])).to.equal(
      initBalanceValue - (await token1.read.balanceOf([testLP.address]))
    );

    // burn 10000  burn  燃烧销毁
    // 调用 TestLP 合约的 burn() 方法，从这个 LP 的流动性头寸中移除 10,000 份流动性。
    // pool.address：指定从哪个 Pool 中移除
    await testLP.write.burn([10000n, pool.address]);
    expect(await pool.read.liquidity()).to.equal(20040000n);

    // create new LP
    const testLP2 = await hre.viem.deployContract("TestLP");
    // 调用 token0 合约的 mint() 方法，给 testLP2 合约铸造并分配 1000 个 token0。
    // 凭空铸造 initBalanceValue 数量的 token0，给 testLP
    await token0.write.mint([testLP2.address, initBalanceValue]);
    await token1.write.mint([testLP2.address, initBalanceValue]);
    await testLP2.write.mint([
      testLP2.address,
      3000n,
      pool.address,
      token0.address,
      token1.address,
    ]);
    expect(await pool.read.liquidity()).to.equal(20043000n);
    // LP1 和 LP2 总共放进 Pool 里的 token0 数量
    const totalToken0 =
      initBalanceValue -
      // 去 token0 合约里查一下：`testLP` 这个地址现在有多少 token0
      (await token0.read.balanceOf([testLP.address]))    
     + (initBalanceValue - (await token0.read.balanceOf([testLP2.address])));
    // 判断池子里面的 token0 是否等于 LP1 和 LP2 减少的 token0 之和
    expect(await token0.read.balanceOf([pool.address])).to.equal(totalToken0);

    //     burn = 减少仓位
    // collect = 提取 Token
    // burn all liquidity for LP
    // burn(20040000n) 减少的是“流动性数量”，不是直接把 Token 从 Pool 余额里转走。
    //  burn
    //  ↓
    // 流动性记录减少
    //  ↓
    // Token 仍然在 Pool
    await testLP.write.burn([20040000n, pool.address]);
    expect(await pool.read.liquidity()).to.equal(3000n);

    // 判断池子里面的 token0 是否等于 LP1 和 LP2 减少的 token0 之和，burn 只是把流动性返回给 LP，不会把 token 返回给 LP
    expect(await token0.read.balanceOf([pool.address])).to.equal(totalToken0);
    // collect, all balance return to testLP
    //  Pool
    //   ↓
    // 把属于 testLP 的 token0 / token1
    //   ↓
    // testLP.address
    await testLP.write.collect([testLP.address, pool.address]);

    // 因为取整的原因，提取流动性之后获得的 token 可能会比之前少一点
    // 最初给 testLP 的 token0  - collect 后 testLP 剩余的 token0 =  还没拿回来的 token0
    expect(
      Number(initBalanceValue - (await token0.read.balanceOf([testLP.address])))
    ).to.lessThan(10);
    expect(
      Number(initBalanceValue - (await token1.read.balanceOf([testLP.address])))
    ).to.lessThan(10);
  });

  it("swap", async function () {
    const { pool, token0, token1, sqrtPriceX96 } = await loadFixture(
      deployFixture
    );
    const testLP = await hre.viem.deployContract("TestLP");

    const initBalanceValue = 100000000000n * 10n ** 18n;
    await token0.write.mint([testLP.address, initBalanceValue]);
    await token1.write.mint([testLP.address, initBalanceValue]);

    // mint 多一些流动性，确保交易可以完全完成
    // liquidityDelta 不是 token0 的数量，而是 流动性数量（liquidity）
    //     token0.write.mint()	铸造 token0
    // token1.write.mint()	铸造 token1
    // testLP.write.mint()	增加流动性头寸
    // LP 提供 Token，Pool 记录 Liquidity。
    const liquidityDelta = 1000000000000000000000000000n;
    // mint 多一些流动性，确保交易可以完全完成
    await testLP.write.mint([
      testLP.address,
      liquidityDelta,
      pool.address,
      token0.address,
      token1.address,
    ]);
    // 读取 testLP 合约当前持有多少 token0，并把结果保存到 lptoken0 变量中。
    const lptoken0 = await token0.read.balanceOf([testLP.address]);
    // 这个数字是开发者之前通过运行代码或计算得到的预期结果，提前写进测试用例。
    expect(lptoken0).to.equal(99995000161384542080378486215n);

    const lptoken1 = await token1.read.balanceOf([testLP.address]);
    expect(lptoken1).to.equal(1000000000000000000000000000n);

    // 通过 TestSwap 合约交易
    const testSwap = await hre.viem.deployContract("TestSwap");
    // 最低价格设为 1000
    const minPrice = 1000;
    const minSqrtPriceX96: bigint = BigInt(
      // 把小数放大 2^96 倍，用整数来保存。
      // encodeSqrtRatioX96(10000, 1)：把“token1 / token0 = 10000”这个价格，转换成 Uniswap V3 的 sqrtPriceX96 格式。
      encodeSqrtRatioX96(minPrice, 1).toString()  // 可以理解为 token0 = 10,000 token1
    );

    // 给 testSwap 合约中打入 token0 用于交易
    await token0.write.mint([testSwap.address, 300n * 10n ** 18n]);

    expect(await token0.read.balanceOf([testSwap.address])).to.equal(
      300n * 10n ** 18n
    );
    expect(await token1.read.balanceOf([testSwap.address])).to.equal(0n);
    // 先“模拟执行”一次 testSwap()，看看如果卖出 100 个 token0，会得到什么结果，但实际上不会真正修改链上状态
    // simulate 模拟调用合约函数
    //     相当于问合约：
    // “如果我现在执行一次 testSwap()，结果会是什么？”

    // 但是不真正执行交易、不改变 Pool 的价格、余额等状态。

    // 所以它类似于：
    // 试运行
    //   ↓
    // 计算这次 Swap 的结果
    //   ↓
    // 返回结果
    //   ↓
    // 但不真正扣 Token
    
    // token0
    //   ↓
    // 卖出 100 个
    //   ↓
    // Pool
    //   ↓
    // 得到 token1
    const result = await testSwap.simulate.testSwap([
      testSwap.address,  //谁来执行这次 Swap？
      100n * 10n ** 18n, // 卖出 100 个 token0
      minSqrtPriceX96,  //Swap 过程中，价格最低不能跌破 1000
      pool.address,  //告诉 testSwap： 我要在哪一个交易池里面进行 Swap？
      token0.address,  //告诉 testSwap： 我要拿哪两个 Token 进行交易。
      token1.address,
    ]);
    //     卖出：
    // 100 token0

    // 得到：
    // ≈ 997,000 token1

    // 为什么不是刚好 1000，0000 token1？
    // 因为池子当前价格是：
    // 1 token0 ≈ 10000 token1

    // 但 Swap 过程中价格会变化。

    // 你卖出大量 token0：
    // 100 token0
    //      ↓
    // Pool
    //      ↓
    // token0 变多
    // token1 变少
    //      ↓
    // token0 相对变便宜

    // 同时还要扣 0.3% 手续费，所以最终拿到的 token1 会低于简单计算的理论值。

    // 1 token0 ≈ 10,000 token1
    //     因此卖出：
    // 100 token0

    // 理论上：
    // 100 × 10,000
    // = 1,000,000 token1
    expect(result.result[0]).to.equal(100000000000000000000n); // 需要 100个 token0
    expect(result.result[1]).to.equal(-996990060009101709255958n); // 大概得到 997,000 token1
    // 这里是真正执行 Swap，而不是模拟
    // testSwap 合约
    //     ↓
    // 真正调用 testSwap()
    //     ↓
    // 卖出 100 个 token0
    //     ↓
    // 在 pool 中进行兑换
    //     ↓
    // 得到约 996,990 个 token1
    //     ↓
    // 真正改变 Pool 的价格和 Token 余额
    await testSwap.write.testSwap([
      testSwap.address,
      100n * 10n ** 18n,  //100 个 token0 的链上实际数量
      minSqrtPriceX96,
      pool.address,
      token0.address,
      token1.address,
    ]);
    // 计算 testSwap 实际花掉了多少 token0。
    //     一开始有 300 个 token0
    //         ↓
    // Swap 后还剩多少 token0？
    //         ↓
    // 300 - 剩余数量
    //         ↓
    // = 实际花掉的 token0
    const costToken0 =
      300n * 10n ** 18n - (await token0.read.balanceOf([testSwap.address]));
      // 读取 testSwap 现在有多少 token1
    const receivedToken1 = await token1.read.balanceOf([testSwap.address]);
    // 读取 Swap 之后 Pool 的新价格
    const newPrice = (await pool.read.sqrtPriceX96()) as bigint;
    // 读取 Swap 之后 Pool 当前的流动性
    const liquidity = await pool.read.liquidity();
    // const sqrtPriceX96 = encodeSqrtRatioX96(10000, 1); 确定了初始价格 = 10000
    //     可以拆成三步理解：

    // 第一步：设定价格比例
    // P=10000/1=100 
    // 也就是 1 个 token0 对应 10000 个 token1。

    // 第二步：对价格开平方
    // 开根号p =100

    // 第三步：转换成 X96 格式
    // sqrtPriceX96=100乘以 2^{96}
    // =7922816251426433759354395033600
    // 初始价格 = 10000
    //     卖出 100 token0  在  testSwap.write.testSwap中  卖出 100 token0 
    //         ↓
    // 扣除手续费
    //         ↓
    // 根据当前 Liquidity 计算价格变化
    //         ↓
    // 得到新的 sqrtPriceX96
    //         ↓
    // 7922737261735934252089901697281
    expect(newPrice).to.equal(7922737261735934252089901697281n);
    // sqrtPriceX96 这是 Swap 之前的价格对应的值 
    // 卖出 100 token0 之后，池子的价格确实向下移动了这么多
    //     那这个“下降”为什么会发生？
    // 核心有 两个因素：
    // ① 卖出 100 token0 → 池子里的 token0 增加、token1 减少
    // ② 0.3% 手续费也会影响实际得到的 token1
    expect(sqrtPriceX96 - newPrice).to.equal(78989690499507264493336319n); // 这句话是在测试 Swap 之后，价格到底下降了多少。
    expect(liquidity).to.equal(liquidityDelta); // 流动性不变

    // 用户消耗了 100 个 token0
    expect(costToken0).to.equal(100n * 10n ** 18n);
    // 用户获得了大约 100 * 10000 个 token1
    // ① 先算初始 sqrtPriceX96
    // 初始价格：10000
    // 所以：sqrt(10000) = 100
    // Uniswap V3 的：sqrtPriceX96 = √价格 × 2^96
    // 因此：
    // sqrtPriceX96
    // = 100 × 2^96
    // = 100 × 79228162514264337593543950336
    //  = 7922816251426433759354395033600
    // ② 卖出 100 token0，先扣 0.3% 手续费
    // 在你这个 卖出 token0、得到 token1 的 Swap 中，手续费扣的是 token0，也就是输入代币
    expect(receivedToken1).to.equal(996990060009101709255958n); //是 Swap 实际执行后，`testSwap` 合约收到的 token1 数量

    // 提取流动性，调用 burn 方法
    await testLP.write.burn([liquidityDelta, pool.address]);
    // ① 一开始给 testLP 铸造多少 token0？
    //     const initBalanceValue =
    //   100000000000n * 10n ** 18n;

    // await token0.write.mint([
    //   testLP.address,
    //   initBalanceValue
    // ]);
    //  testLP 原来有很多 token0； 100000000000n * 10n ** 18n;
    //         ↓
    // ② 然后 testLP 提供流动性
    // 提供流动性    testLP.write.mint   让 testLP 向 pool 提供流动性  100000000000n
    // 注意 liquidityDelta 是 Liquidity 数量，不是 token0 数量。
    // 但是执行 testLP.mint() 的过程中，Pool 会从 testLP 转走一部分 token0 和 token1。
    //         ↓
    // Pool 拿走一部分 token0
    //         ↓
    // testLP 剩下：
    // 99995000161384542080378486215
    // 查看当前 token 数量
    expect(await token0.read.balanceOf([testLP.address])).to.equal(
      99995000161384542080378486215n
    );
    // 提取 token
    await testLP.write.collect([testLP.address, pool.address]);
    // 判断 token 是否返回给 testLP，并且大于原来的数量，因为收到了手续费，并且有交易换入了 token0
    // 初始的 token0 是 const initBalanceValue = 100000000000n * 10n ** 18n;
    // 1. 最开始给 testLP：流入 1000 亿 token0
    //     const initBalanceValue =
    //   100000000000n * 10n ** 18n;
    // await token0.write.mint([
    //   testLP.address,
    //   initBalanceValue
    // ]);
    // 2. testLP 提供流动性：流出一部分 token0
    // 3. Swap：  100 token0：从 testSwap 流入 Pool
    //     Swap：
    // testSwap
    //   │
    //   │ 流出 100 token0
    //   ↓
    // Pool
    // 4. burn：流动性取出，但 token0 还没回 testLP
    // 5. collect：Pool → testLP，token0 最终流入
    expect(await token0.read.balanceOf([testLP.address])).to.equal(
      100000000099999999999999999998n
    );
  });
});
