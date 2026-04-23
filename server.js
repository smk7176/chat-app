const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const { v4: uuidv4 } = require("uuid");

const app = express();
app.use(cors());

const server = http.createServer(app);

// ======================
// ⚡ SOCKET.IO SETUP
// ======================
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

// ======================
// 🔗 MONGODB CONNECT
// ======================
mongoose
  .connect(
    "mongodb+srv://smkchat_db_user:yhjDHw8A2bl1dmtR@cluster0.cgo6vlw.mongodb.net/chat?retryWrites=true&w=majority"
  )
  .then(() => console.log("🟢 MongoDB Connected"))
  .catch((err) => console.log("Mongo Error:", err));

// ======================
// 📦 MESSAGE MODEL
// ======================
const Message = mongoose.model("Message", {
  room: String,
  nickname: String,
  text: String,
  time: Number,
});

// ======================
// 🧠 MEMORY STATE
// ======================
const users = {}; // socketId -> {nickname, room}
const rooms = {}; // room -> Set(socketId)

// ======================
// 🔧 HELPERS
// ======================
function getRoomUsers(room) {
  if (!rooms[room]) return [];

  return Array.from(rooms[room])
    .map((id) => users[id])
    .filter(Boolean);
}

function emitRoomUsers(room) {
  io.to(room).emit("roomUsers", getRoomUsers(room));
}

// ======================
// ⚡ SOCKET EVENTS
// ======================
io.on("connection", (socket) => {
  console.log("🟢 Connected:", socket.id);

  // ======================
  // 🏠 JOIN ROOM
  // ======================
  socket.on("joinRoom", async ({ room, nickname }) => {
    if (!rooms[room]) rooms[room] = new Set();

    const prevRoom = users[socket.id]?.room;

    // leave previous room
    if (prevRoom && rooms[prevRoom]) {
      rooms[prevRoom].delete(socket.id);
      socket.leave(prevRoom);
      emitRoomUsers(prevRoom);
    }

    // join new room
    socket.join(room);
    rooms[room].add(socket.id);

    users[socket.id] = {
      id: socket.id,
      nickname,
      room,
    };

    // 📥 load old messages
    const oldMessages = await Message.find({ room })
      .sort({ time: 1 })
      .limit(50);

    socket.emit("oldMessages", oldMessages);

    // 📢 system message
    io.to(room).emit("system", {
      message: `${nickname} joined ${room}`,
    });

    emitRoomUsers(room);
  });

  // ======================
  // 💬 MESSAGE
  // ======================
  socket.on("message", async ({ room, text, nickname }) => {
    if (!text) return;

    const msg = new Message({
      room,
      nickname,
      text,
      time: Date.now(),
    });

    await msg.save();

    io.to(room).emit("message", {
      id: uuidv4(),
      nickname,
      text,
      time: Date.now(),
    });
  });

  // ======================
  // ✍️ TYPING INDICATOR
  // ======================
  socket.on("typing", ({ room, nickname, isTyping }) => {
    socket.to(room).emit("typing", {
      nickname,
      isTyping,
    });
  });

  // ======================
  // 💌 PRIVATE MESSAGE (DM)
  // ======================
  socket.on("privateMessage", ({ toSocketId, from, text }) => {
    io.to(toSocketId).emit("privateMessage", {
      from,
      text,
      time: Date.now(),
    });
  });

  // ======================
  // 🔴 DISCONNECT
  // ======================
  socket.on("disconnect", () => {
    const user = users[socket.id];

    if (user?.room && rooms[user.room]) {
      rooms[user.room].delete(socket.id);
      emitRoomUsers(user.room);
    }

    delete users[socket.id];

    console.log("🔴 Disconnected:", socket.id);
  });
});

// ======================
// 🚀 START SERVER (RENDER READY)
// ======================
const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});