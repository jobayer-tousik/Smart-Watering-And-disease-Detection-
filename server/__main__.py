"""Run the server:  python -m server        (add --mock to simulate the hardware)"""
import os
import socket
import sys

if "--mock" in sys.argv:  # must be set before the config module is imported
    os.environ["MOCK_DEVICE"] = "1"

import uvicorn  # noqa: E402

from . import config  # noqa: E402


def listening_sockets() -> list[socket.socket]:
    """IPv4 and IPv6. On Windows "localhost" tries ::1 first; with only an IPv4 server every new connection loses
    about 0.2 s before the browser falls back to IPv4, which made the whole website feel slow."""
    socks = []
    s4 = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s4.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s4.bind((config.HOST, config.PORT))
    socks.append(s4)
    if socket.has_ipv6:
        try:
            s6 = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
            s6.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            s6.bind(("::", config.PORT))
            socks.append(s6)
        except OSError:
            pass
    return socks


if __name__ == "__main__":
    server = uvicorn.Server(uvicorn.Config("server.app:app", log_level="info"))
    server.run(sockets=listening_sockets())
