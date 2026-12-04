import asyncio
from uuid import uuid4


async def request_confirmation(pending, emit, tool, args, timeout=120, on_timeout=None):
    if not emit:
        return False

    request_id = str(uuid4())
    future = asyncio.get_running_loop().create_future()
    pending[request_id] = future
    try:
        emit({"id": request_id, "tool": tool, "args": args})
        try:
            return await asyncio.wait_for(future, timeout)
        except asyncio.TimeoutError:
            if on_timeout:
                on_timeout(request_id)
            return None
    finally:
        pending.pop(request_id, None)
