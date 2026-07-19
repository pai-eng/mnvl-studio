#!/usr/bin/env python3
"""MNVL Studio 本地服务器:等价于 python3 -m http.server,
但对所有响应加 no-cache 头,更新版本后浏览器永远拿到最新文件,无需手动强刷。"""
import os, http.server

PORT = 8000
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

if __name__ == '__main__':
    print(f'MNVL Studio → http://localhost:{PORT}  (Ctrl+C 停止)')
    http.server.ThreadingHTTPServer(('', PORT), NoCacheHandler).serve_forever()
