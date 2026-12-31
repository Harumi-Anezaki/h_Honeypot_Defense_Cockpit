"""README のデモ GIF を録画する時の操作手順（AI エージェントの録画スキルが読む）

先に `py tools/generate_mock_logs.py` で模擬ログを作っておく。
"""
SERVER = ["npm", "start"]
SERVER_CWD = "dashboard"
URL = "http://127.0.0.1:5173/?source=mock&range=7d"
SIZE = (1280, 720)
COLOR_SCHEME = "dark"
# 画面全体が動き続けるので、既定の5MBでは短くても収まらない
MAX_MB = 8
BROWSER = {"channel": "chromium", "args": ["--enable-unsafe-webgpu"]}
ALT = {
    "README.md": "The dashboard replaying simulated attacks on a 3D globe",
    "README.ja.md": "模擬の攻撃が3D地球儀に飛んでくる、ダッシュボードの画面",
    "README.zh-CN.md": "仪表盘在 3D 地球仪上回放模拟攻击的画面",
}


def prepare(demo):
    demo.page.wait_for_selector(".stage.is-lit")
    demo.wait(3)


def run(demo):
    demo.wait(2)
    demo.click(".countries .ranking button >> nth=1", after=2.5)
