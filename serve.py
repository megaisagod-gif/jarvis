"""Run JARVIS locally on this computer:  python serve.py  ->  http://localhost:8765"""
import functools, http.server, os, threading, webbrowser

PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    # older Pythons (e.g. the one preinstalled on macOS) don't know these types;
    # Safari refuses to run a module or stream WebAssembly served with the wrong type
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
                      ".webmanifest": "application/manifest+json", ".task": "application/octet-stream"}


handler = functools.partial(Handler, directory=os.path.dirname(os.path.abspath(__file__)))
server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
print(f"J.A.R.V.I.S. online at http://localhost:{PORT}  (Ctrl+C to stop)")
if not os.environ.get("JARVIS_NO_BROWSER"):
    threading.Timer(0.8, lambda: webbrowser.open(f"http://localhost:{PORT}")).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    print("\nGoodbye, sir.")
