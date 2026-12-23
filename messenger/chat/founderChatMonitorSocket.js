/**
 * GPA FOUNDER MESSENGER MONITOR
 * Read-only access to teacher <-> student conversations.
 * Does not join participant rooms and never changes message receipts.
 */

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const MessengerConversation = require("./messengerConversation");
const PrimaryUserMessage = require("./primaryUserMessage");

const FOUNDER_ROOM = "gpa:founder:chat-monitor";

function isFounder(socket) {
    return Boolean(socket && socket.userRole === "founder" && socket.userId);
}

function safeUser(user) {
    if (!user) return null;
    return {
        _id: String(user._id),
        name: user.name || user.fullName || user.username || "Unknown",
        role: String(user.role || "").toLowerCase()
    };
}

class FounderChatMonitorSocket {
    initialize(io) {
        if (!io) throw new Error("Socket.IO instance is required.");

        io.on("connection", (socket) => {
            // The existing primary chat socket authenticates this connection first.
            // Re-verify the token here as defense in depth; never trust client role data.
            const token = socket.handshake?.auth?.token;
            let decoded;
            try {
                if (!token) return;
                decoded = jwt.verify(token, process.env.JWT_SECRET);
            } catch (_) {
                return;
            }

            if (!decoded?.id || String(decoded.role || "").toLowerCase() !== "founder") {
                return;
            }

            // Only the verified Founder identity can enter this private room.
            socket.userId = String(decoded.id);
            socket.userRole = "founder";
            socket.join(FOUNDER_ROOM);

            socket.on("gpa:founder:chat-monitor:list", async () => {
                if (!isFounder(socket)) return;
                try {
                    const conversations = await MessengerConversation.find({})
    .select("participants lastMessageAt status")
                        .populate("participants", "name fullName username role")
                        .sort({ lastMessageAt: -1, updatedAt: -1 })
                        .lean();

                    const items = conversations.flatMap((conversation) => {
                        const people = (conversation.participants || []).map(safeUser).filter(Boolean);
                        const teacher = people.find((person) => person.role === "teacher");
                        const student = people.find((person) => person.role === "student");
                        if (!teacher || !student || people.length !== 2) return [];
                        return [{
    conversationId: String(conversation._id),
    teacher,
    student,
    status: conversation.status || "active",
    lastMessageAt: conversation.lastMessageAt || null
}];
                    });

                    socket.emit("gpa:founder:chat-monitor:list:received", items);
                } catch (error) {
                    console.error("[GPA FOUNDER CHAT MONITOR] List failed:", error);
                    socket.emit("gpa:founder:chat-monitor:error", { message: "Unable to load conversations." });
                }
            });

            socket.on("gpa:founder:chat-monitor:history", async (data) => {
                if (!isFounder(socket)) return;
                const conversationId = String(data?.conversationId || "");
                if (!mongoose.Types.ObjectId.isValid(conversationId)) {
                    socket.emit("gpa:founder:chat-monitor:history:received", { conversationId, messages: [] });
                    return;
                }

                try {
                    const conversation = await MessengerConversation.findOne({
    _id: conversationId
}).populate("participants", "name fullName username role");

                    const people = (conversation?.participants || []).map(safeUser).filter(Boolean);
                    const validPair = people.length === 2 &&
                        people.some((person) => person.role === "teacher") &&
                        people.some((person) => person.role === "student");

                    if (!validPair) {
                        socket.emit("gpa:founder:chat-monitor:history:received", { conversationId, messages: [] });
                        return;
                    }

                    const messages = await PrimaryUserMessage.find({ conversationId })
                        .sort({ sentAt: 1, _id: 1 })
                        .select("conversationId senderId receiverId messageId text sender sentAt deliveryStatus deliveredAt readAt")
                        .lean();

                    // Read-only: no delivery/read events and no updates to message documents.
                    socket.emit("gpa:founder:chat-monitor:history:received", {
                        conversationId,
                        teacher: people.find((person) => person.role === "teacher"),
                        student: people.find((person) => person.role === "student"),
                        messages
                    });

                      socket.emit("gpa:founder:chat-monitor:history:received", {
        conversationId,
        status: conversation.status || "active",
        teacher: people.find((person) => person.role === "teacher"),
        student: people.find((person) => person.role === "student"),
        messages
    });
                } catch (error) {
                    console.error("[GPA FOUNDER CHAT MONITOR] History failed:", error);
                    socket.emit("gpa:founder:chat-monitor:history:received", { conversationId, messages: [] });
                }
                
            });
        });

        console.log("[GPA FOUNDER CHAT MONITOR] Read-only socket initialized.");
    }
}

module.exports = new FounderChatMonitorSocket();
