"""A Cube Lite (or a Cube Matrix) simulated on this computer: it answers the
commands of LAN Control over TCP and UDP on the lamp's own ports, so the
integration is set up on it as on a real lamp (conftest.lamp)."""
import asyncio
import base64
import json

TCP_PORT, UDP_PORT = 55443, 55444


class SimulatedLamp(asyncio.DatagramProtocol):
    """``received``: every command, as (method, params), in order. ``props``:
    what get_prop answers (a Cube Lite: nothing). ``refuse``: the methods
    answered with an error. ``closes``: a TCP connection is closed after a
    command instead of answering it. ``silent_udp``: nothing is answered over
    UDP (a network that blocks it). A Cube Matrix connects back for its music
    connection (set_music) unless ``connects_back`` is False."""

    def __init__(self, ip="127.0.0.1", model="CubeLite", device_id="0x000000001234abcd", props=None):
        self.ip = ip
        self.capabilities = {
            "id": device_id, "model": model, "name": "", "fw_ver": "1", "support": "", "power": "on", "bright": "50",
        }
        self.props = props or {}
        self.received = []
        self.refuse = {}
        self.closes = self.silent_udp = False
        self.connects_back = True
        self._writers = set()
        self._music = set()

    # What the tests read.
    def methods(self):
        return [method for method, _ in self.received]

    def sent(self, method):
        """The params of every ``method`` received."""
        return [params for name, params in self.received if name == method]

    def frames(self):
        """Every frame drawn, as its 100 (r, g, b) from the bottom left."""
        found = []
        for (text,) in self.sent("update_leds"):
            data = base64.b64decode(text)
            found.append([tuple(data[at:at + 3]) for at in range(0, len(data), 3)])
        return found

    def shown(self):
        """The colours in the last frame, black left out."""
        return set(self.frames()[-1]) - {(0, 0, 0)}

    def clear(self):
        self.received.clear()

    # On and off the network.
    async def start(self):
        loop = asyncio.get_running_loop()
        self._server = await asyncio.start_server(self._serve, self.ip, TCP_PORT)
        self._udp, _ = await loop.create_datagram_endpoint(lambda: self, local_addr=(self.ip, UDP_PORT))

    async def stop(self):
        if self._server is None:
            return
        self._server.close()
        self._udp.close()
        for writer in list(self._writers):
            writer.close()
        for task in list(self._music):
            task.cancel()
        self._server = None
        await asyncio.sleep(0)

    def _answer(self, message):
        method, params = message["method"], message.get("params", [])
        self.received.append((method, params))
        if method in self.refuse:
            return {"id": message["id"], "error": self.refuse[method]}
        if method == "set_music" and self.connects_back:
            task = asyncio.ensure_future(self._connect_back(*params[1:]))
            self._music.add(task)
            task.add_done_callback(self._music.discard)
        if method == "get_prop":
            if not self.props:
                return None
            return {"id": message["id"], "result": [self.props.get(name, "") for name in params]}
        return {"id": message["id"], "result": ["ok"]}

    async def _connect_back(self, host, port):
        """The music connection: its commands are taken, never answered."""
        reader, writer = await asyncio.open_connection(host, port, local_addr=(self.ip, 0))
        self._writers.add(writer)
        try:
            while line := await reader.readline():
                message = json.loads(line)
                self.received.append((message["method"], message.get("params", [])))
        except ConnectionError:
            pass
        finally:
            self._writers.discard(writer)
            writer.close()

    async def _serve(self, reader, writer):
        self._writers.add(writer)
        try:
            while line := await reader.readline():
                answer = self._answer(json.loads(line))
                if self.closes:
                    break
                if answer is not None:
                    writer.write(json.dumps(answer).encode() + b"\r\n")
                    await writer.drain()
        except (ConnectionError, ValueError):
            pass
        finally:
            self._writers.discard(writer)
            writer.close()

    def connection_made(self, transport):
        self._transport = transport

    def datagram_received(self, data, addr):
        if self.silent_udp:
            return
        message = json.loads(data)
        if message["method"] == "udp_sess_new":
            answer = {"id": message["id"], "method": "udp_sess_token", "params": {"token": "0" * 32}}
        else:
            answer = self._answer(message)
            if message["method"] == "update_leds" and "error" not in (answer or {}):
                return  # a frame is never answered
        if answer is not None:
            self._transport.sendto(json.dumps(answer).encode() + b"\r\n", addr)
