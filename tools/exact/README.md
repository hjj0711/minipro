# 精确枚举工具（离线，不进小程序包）

依赖：python3 + numpy + numba（`pip install numpy numba`）。

- `core.py`：枚举全部开奖（双色球 17,721,088 种、大乐透 21,425,712 种），算一批号码「至少中一注」的精确概率 `p_any`、中奖注数分布等。
- `dlt_opt.py`：在精确目标上做模拟退火，找大乐透 k 注最优批次（可限定前区在最冷 share 内）。
  `DLT_MODEL=../../miniprogram/dlt_model.js SA_OUT=out python dlt_opt.py <k> 0.3 <seed> <iters>`
- `gen_dlt_templates.py`：把 SA 结果写成 `miniprogram/dlt_templates.js`（每个 k 一组模板 + 精确 p）。
- `verify_js.py`：调用小程序自己的 JS 出码（node），对每一批算精确 p，和理论最优 / 模板值比对。

双色球定理：蓝球互不相同、红球两两最多共用 1 个号时，k 注（k ≤ 16）至少中一注的概率
P*(k) = 1 − (16−k)/16 · (1 − k·5428/1107568)，这是所有选法里的最大值（并集界取等号）。
