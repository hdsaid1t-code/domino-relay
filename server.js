// Domino Online Relay Server
// Bridges two players using a 4-digit room code
const net = require('net');

const rooms = {}; // code -> { host: Socket, pending: Buffer }

function bridge(sock1, sock2) {
    sock1.on('data', d => { if (!sock2.destroyed) sock2.write(d); });
    sock2.on('data', d => { if (!sock1.destroyed) sock1.write(d); });
    sock1.on('close', () => { if (!sock2.destroyed) sock2.destroy(); });
    sock2.on('close', () => { if (!sock1.destroyed) sock1.destroy(); });
    sock1.on('error', () => { if (!sock2.destroyed) sock2.destroy(); });
    sock2.on('error', () => { if (!sock1.destroyed) sock1.destroy(); });
}

const server = net.createServer(socket => {
    let buf = '';
    let done = false;

    socket.setTimeout(300000); // 5 min

    socket.on('data', data => {
        if (done) return;
        buf += data.toString('utf8');
        const nl = buf.indexOf('\n');
        if (nl === -1) return;

        const line = buf.substring(0, nl).trim();
        const rest = buf.substring(nl + 1);
        done = true;
        socket.removeAllListeners('data');

        if (line.startsWith('HOST:')) {
            const code = line.substring(5).trim();
            if (rooms[code]) {
                socket.write('ERROR:CODE_IN_USE\n');
                socket.destroy();
                return;
            }
            rooms[code] = { host: socket, pending: rest };
            socket.write('WAITING\n');
            console.log('HOST created room:', code);

            // Auto-expire room after 5 min
            socket._roomCode = code;
            socket._roomTimer = setTimeout(() => {
                if (!socket.destroyed) {
                    socket.write('ERROR:TIMEOUT\n');
                    socket.destroy();
                }
                delete rooms[code];
            }, 300000);

        } else if (line.startsWith('JOIN:')) {
            const code = line.substring(5).trim();
            const room = rooms[code];
            if (!room) {
                socket.write('ERROR:NOT_FOUND\n');
                socket.destroy();
                return;
            }
            clearTimeout(room.host._roomTimer);
            delete rooms[code];
            console.log('CLIENT joined room:', code);

            room.host.write('READY\n');
            socket.write('READY\n');

            // Bridge remaining buffered data
            if (rest) socket.unshift(Buffer.from(rest, 'utf8'));
            if (room.pending) room.host.unshift(Buffer.from(room.pending, 'utf8'));

            bridge(room.host, socket);
        } else {
            socket.write('ERROR:INVALID\n');
            socket.destroy();
        }
    });

    socket.on('close', () => {
        const code = socket._roomCode;
        if (code && rooms[code]) {
            clearTimeout(socket._roomTimer);
            delete rooms[code];
        }
    });

    socket.on('error', () => socket.destroy());
    socket.on('timeout', () => socket.destroy());
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log('Relay server on port', PORT));
