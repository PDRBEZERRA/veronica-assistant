import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from tool_confirmation import request_confirmation


class ToolConfirmationTests(unittest.IsolatedAsyncioTestCase):
    async def test_confirmation_resolves_and_cleans_up_pending_request(self):
        pending = {}
        request = None

        def emit(data):
            nonlocal request
            request = data
            asyncio.get_running_loop().call_soon(pending[data["id"]].set_result, True)

        result = await request_confirmation(pending, emit, "criar_lembrete", {"titulo": "Ligar"})

        self.assertTrue(result)
        self.assertEqual(request["tool"], "criar_lembrete")
        self.assertEqual(request["args"], {"titulo": "Ligar"})
        self.assertEqual(pending, {})

    async def test_denial_and_timeout_never_authorize(self):
        pending = {}
        expired = []

        def deny(data):
            asyncio.get_running_loop().call_soon(pending[data["id"]].set_result, False)

        self.assertFalse(await request_confirmation(pending, deny, "criar_lembrete", {}))
        self.assertIsNone(await request_confirmation(
            pending, lambda _data: None, "criar_lembrete", {}, timeout=0.01, on_timeout=expired.append
        ))
        self.assertFalse(await request_confirmation(pending, None, "criar_lembrete", {}))
        self.assertEqual(len(expired), 1)
        self.assertEqual(pending, {})


if __name__ == "__main__":
    unittest.main()
