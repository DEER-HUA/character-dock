# 输入安全主机测试

测试编译真实的 `serial_transport.c`、`json_lexical.c`、`protocol.c` 和现有
ESP-IDF 安装中的 cJSON。UART 使用内存字节流 shim；controller 接受回调仅计数，
不链接 GPIO、RMT 或实际 motion_controller，也不打开串口。

需要 Python 3 和本机 C 编译器（GCC、Clang 或 TinyCC），不使用 Xtensa 编译器。
编译产物与测试头文件位于临时目录，测试结束自动清理；不增加 Python 包依赖。

在固件目录运行：

```powershell
$env:IDF_PATH = 'D:\Espressif\.espressif\v5.5.5\esp-idf'
$env:CC = Join-Path $env:TEMP 'character-dock-host-tools\tcc\tcc.exe'
python -m unittest discover -s tests/host -v
```

`CC` 可以改成本机 GCC/Clang 的路径。上述 TinyCC 是本轮从官方 releases 下载、
解压到临时目录的测试工具，没有安装到系统或加入固件依赖。版本 0.9.27 win64，
压缩包 SHA256：`34a721949a2583fdff725312da092fa0f5f1f284b702e6f811c6954714faabb2`。
下载入口：<https://download.savannah.gnu.org/releases/tinycc/tcc-0.9.27-win64-bin.zip>。

可选 `HOST_CFLAGS_JSON` / `HOST_LDFLAGS_JSON` 为额外参数的 JSON 数组。
测试覆盖非法数字、控制字符/escape、NUL、CR 正文、CRLF、511/512/513-byte 边界、
超长与无效帧恢复、分块/多帧，以及合法 ping/stop/yaw 的协议回归。
词法函数只检查 token，JSON 对象/数组结构仍由 cJSON 验证。
