import { Server } from "socket.io";

export const initRealtime = (server) => {
  const io = new Server(server, {
    cors: { origin: true },
  });

  io.on("connection", (socket) => {
    socket.on("disconnect", () => {
      // connection closed
    });
  });

  return io;
};
