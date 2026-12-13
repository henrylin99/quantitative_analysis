"""重量级状态接口的缓存基建：TTL 缓存 + 后台原生线程重算。

背景：生产部署用 gunicorn eventlet 单 worker——任何阻塞调用（全盘 os.walk、
大库 pandas 扫描）都会冻结唯一的事件循环，全站请求挂起。本模块把
「请求路径零阻塞」的缓存策略收敛到一处，供存储治理、分钟库统计等
重量级只读状态接口复用：

- TTL 内直读缓存；
- 过期后台重算（原生线程，eventlet 环境经 tpool 下放），请求端先回旧值；
- 冷启动返回 placeholder（带 computing 标记），不内联计算。
"""
from typing import Any, Callable, Dict, Optional

import threading
import time

from loguru import logger


def is_eventlet_patched() -> bool:
    """eventlet 0.41 实测 is_monkey_patched('threading') 恒为 False（socket/time/os
    正常），故以 socket+time 双重探测——gunicorn eventlet worker 必 patch socket。"""
    try:
        from eventlet import patcher

        return patcher.is_monkey_patched("socket") or patcher.is_monkey_patched("time")
    except Exception:
        return False


def compute_off_hub(fn: Callable[[], Any]) -> Any:
    """在原生线程执行阻塞扫描：eventlet 环境走 tpool（hub 可继续服务其他请求），
    普通多线程服务器（开发环境，无 monkey-patch）直接调用。"""
    if is_eventlet_patched():
        import eventlet.tpool

        return eventlet.tpool.execute(fn)
    return fn()


def spawn_background(fn: Callable[[], None]) -> None:
    """把阻塞计算派发到后台：eventlet 环境走 spawn_n（内部再下放原生线程），
    普通服务器起守护线程。"""
    if is_eventlet_patched():
        import eventlet

        eventlet.spawn_n(compute_off_hub, fn)
    else:
        threading.Thread(target=fn, daemon=True).start()


class TtlStatusCache:
    """TTL 缓存 + 过期后台原生线程重算；冷启动返回 placeholder，请求路径零阻塞。"""

    def __init__(self, ttl_seconds: int, placeholder: Callable[[], Dict[str, Any]]):
        self._ttl = ttl_seconds
        self._placeholder = placeholder
        self._lock = threading.Lock()
        self._value: Optional[Dict[str, Any]] = None
        self._at: float = 0.0
        self._refreshing = False

    def get(self, compute: Callable[[], Dict[str, Any]]) -> Dict[str, Any]:
        with self._lock:
            cache = self._value
            fresh = cache is not None and (time.monotonic() - self._at) < self._ttl
            start = not fresh and not self._refreshing
            if start:
                self._refreshing = True
        if fresh:
            return cache
        if start:

            def _work() -> None:
                try:
                    result = compute()
                    with self._lock:
                        self._value = result
                        self._at = time.monotonic()
                except Exception:
                    logger.exception("状态缓存后台重算失败")
                finally:
                    with self._lock:
                        self._refreshing = False

            try:
                spawn_background(_work)
            except Exception:
                with self._lock:
                    self._refreshing = False
                logger.exception("状态缓存后台重算调度失败")
        if cache is not None:
            return cache
        return self._placeholder()
