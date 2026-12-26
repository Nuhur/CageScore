"""Runs the server behind the CageScore window: python serve.py [port]"""
import os
import sys
import threading
import time


def stop_with(pid):
    """Stop when the window goes, even if it crashed. This watches the window's
    process rather than waiting on stdin, because on Windows a thread waiting on
    stdin can freeze any library that so much as looks at it while loading."""
    if os.name == "nt":
        import ctypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = ctypes.c_void_p
        k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        handle = k.OpenProcess(0x00100000, False, pid)          # SYNCHRONIZE
        if handle:
            k.WaitForSingleObject(handle, 0xFFFFFFFF)
    else:
        while True:
            try:
                os.kill(pid, 0)
            except OSError:
                break
            time.sleep(1)
    os._exit(0)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    if len(sys.argv) > 2:
        threading.Thread(target=stop_with, args=(int(sys.argv[2]),), daemon=True).start()
    began = time.time()
    import uvicorn
    from app.main import app
    print(f"CageScore is running at http://127.0.0.1:{port} (loaded in {time.time() - began:.1f}s)", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
