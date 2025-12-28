const express = require("express");
const cors = require("cors");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");
const dotenv = require("dotenv");
const bcrypt = require("bcrypt");

dotenv.config();

const connectDB = require("./config/db");
const User = require("./models/User");
const FriendRequest = require("./models/FriendRequest");
const Message = require("./models/Message");
const { buildSocialNetworkFromData } = require("./logic/socialNetwork");

connectDB();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);
const io = new Server(server);

// helper: next numeric ID
async function getNextNumericId() {
  const lastUser = await User.findOne().sort({ numericId: -1 }).lean();
  return lastUser ? lastUser.numericId + 1 : 1;
}
function userDisplayName(user) {
  if (!user) return "Unknown";
  return user.username || user.login || `User ${user.numericId}`;
}

/* ========== AUTH ========== */


app.post("/api/register", async (req, res) => {
  try {
    const { login, password } = req.body;
    if (!login || !password) {
      return res.json({ success: false, message: "Login and password required" });
    }
    const existing = await User.findOne({ login });
    if (existing) {
      return res.json({ success: false, message: "Login already taken" });
    }
    const numericId = await getNextNumericId();
    const passwordHash = await bcrypt.hash(password, 10);
    await User.create({ numericId, login, passwordHash });
    res.json({ success: true, message: "Registered successfully" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error during register" });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { login, password } = req.body;
    const user = await User.findOne({ login });
    if (!user) return res.json({ success: false, message: "Invalid credentials" });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.json({ success: false, message: "Invalid credentials" });

    res.json({
      success: true,
      userId: user.numericId,
      hasUsername: !!user.username
    });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error during login" });
  }
});

app.post("/api/set-username", async (req, res) => {
  try {
    const { userId, username } = req.body;
    if (!userId || !username) {
      return res.json({ success: false, message: "userId and username required" });
    }
    const user = await User.findOneAndUpdate(
      { numericId: userId },
      { username },
      { new: true }
    );
    if (!user) return res.json({ success: false, message: "User not found" });
    res.json({ success: true, message: "Username updated" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error" });
  }
});

/* ========== DASHBOARD / SOCIAL GRAPH ========== */

app.get("/api/home", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    const users = await User.find().lean();
    const total_members = users.length;

    // for login page badge
    if (userId === 0) {
      return res.json({ total_members });
    }

    const me = users.find((u) => u.numericId === userId);
    if (!me) return res.json({ error: "User not found" });

    const accepted = await FriendRequest.find({ status: "accepted" }).lean();

    // ✅ NEW: pending outgoing requests (for cancel request feature)
    const pendingOutgoing = await FriendRequest.find({
      fromId: userId,
      status: "pending"
    }).lean();

    const pendingSet = new Set(pendingOutgoing.map(r => r.toId));

    const sn = buildSocialNetworkFromData(users, accepted);

    const meInfo = sn.getUserInfo(userId);
    const gStats = sn.getGroupStatistics();

    const idToUser = new Map();
    users.forEach((u) => idToUser.set(u.numericId, u));

    const myFriendsSet = sn.adjacencyList.get(userId) || new Set();
    const friendsIds = Array.from(myFriendsSet);

    // friends block
    const friends = friendsIds.map((fid) => {
      const mutualIds = sn.getMutualFriends(userId, fid);
      const mutual_friends = mutualIds.map((mid) => ({
        id: mid,
        username: userDisplayName(idToUser.get(mid))
      }));
      return {
        id: fid,
        username: userDisplayName(idToUser.get(fid)),
        mutual_friends
      };
    });

    // suggestions
    const suggestionIds = sn.suggestFriends(userId, 10);
    const suggestions = suggestionIds.map((sid) => {
      const friendIdsSet = myFriendsSet;
      const sFriends = sn.adjacencyList.get(sid) || new Set();
      let mutualCount = 0;
      for (const f of sFriends) {
        if (friendIdsSet.has(f)) mutualCount++;
      }
      return {
        id: sid,
        username: userDisplayName(idToUser.get(sid)),
        mutual_count: mutualCount
      };
    });

    // members
    const members = users.map((u) => {
      const is_friend = myFriendsSet.has(u.numericId);
      const uFriends = sn.adjacencyList.get(u.numericId) || new Set();
      const mutualIds = [];
      for (const f of uFriends) {
        if (myFriendsSet.has(f)) mutualIds.push(f);
      }
      const mutual_friends = mutualIds.map((mid) => ({
        id: mid,
        username: userDisplayName(idToUser.get(mid))
      }));
      return {
        id: u.numericId,
        username: userDisplayName(u),
        is_friend,
        mutual_count: mutual_friends.length,
        mutual_friends,
        // ✅ NEW FIELD
        request_sent: pendingSet.has(u.numericId)
      };
    });

    const group_stats = {
      total_members,
      total_components: gStats.totalGroups,
      largest_group_size: gStats.largestGroupSize,
      my_component_size: meInfo?.groupSize || 1
    };

    res.json({
      user: {
        id: me.numericId,
        username: userDisplayName(me),
        login: me.login,
        friendsCount: meInfo?.numFriends || 0
      },
      total_members,
      friends,
      suggestions,
      members,
      group_stats
    });
  } catch (err) {
    console.error(err);
    res.json({ error: "Server error in /api/home" });
  }
});


/* ========== NOTIFICATIONS & FRIEND REQUESTS ========== */

app.get("/api/notifications", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.json({ success: true, requests: [] });

    const pending = await FriendRequest.find({
      toId: userId,
      status: "pending"
    }).lean();

    const users = await User.find().lean();
    const idToUser = new Map();
    users.forEach((u) => idToUser.set(u.numericId, u));

    const requests = pending.map((r) => ({
      fromId: r.fromId,
      fromUsername: userDisplayName(idToUser.get(r.fromId))
    }));

    res.json({ success: true, requests });
  } catch (err) {
    console.error(err);
    res.json({ success: false, requests: [] });
  }
});

app.post("/api/add-friend", async (req, res) => {
  try {
    const { fromId, toId } = req.body;
    if (!fromId || !toId) {
      return res.json({ success: false, message: "Missing fromId or toId" });
    }

    const existingAccepted = await FriendRequest.findOne({
      $or: [
        { fromId, toId, status: "accepted" },
        { fromId: toId, toId: fromId, status: "accepted" }
      ]
    });
    if (existingAccepted) {
      return res.json({ success: false, message: "Already friends" });
    }

    const existingPending = await FriendRequest.findOne({
      fromId,
      toId,
      status: "pending"
    });
    if (existingPending) {
      return res.json({ success: true, message: "Request already sent" });
    }

    await FriendRequest.create({ fromId, toId, status: "pending" });
    res.json({ success: true, message: "Friend request sent" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error in add-friend" });
  }
});

app.post("/api/remove-friend", async (req, res) => {
  try {
    const { userId, friendId } = req.body;
    if (!userId || !friendId) {
      return res.json({ success: false, message: "Missing IDs" });
    }

    await FriendRequest.deleteMany({
      $or: [
        { fromId: userId, toId: friendId, status: "accepted" },
        { fromId: friendId, toId: userId, status: "accepted" }
      ]
    });

    res.json({ success: true, message: "Friend removed" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error in remove-friend" });
  }
});

app.post("/api/respond-request", async (req, res) => {
  try {
    const { userId, fromId, accept } = req.body;
    if (!userId || !fromId) {
      return res.json({ success: false, message: "Missing IDs" });
    }

    const request = await FriendRequest.findOne({
      fromId,
      toId: userId,
      status: "pending"
    });

    if (!request) {
      return res.json({ success: false, message: "Request not found" });
    }

    if (accept) {
      request.status = "accepted";
      await request.save();
      res.json({ success: true, message: "Friend request accepted" });
    } else {
      await request.deleteOne();
      res.json({ success: true, message: "Friend request rejected" });
    }
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error in respond-request" });
  }
});

app.post("/api/cancel-request", async (req, res) => {
  try {
    const { fromId, toId } = req.body;
    if (!fromId || !toId) {
      return res.json({ success: false, message: "Missing IDs" });
    }

    await FriendRequest.deleteOne({
      fromId,
      toId,
      status: "pending"
    });

    res.json({ success: true, message: "Request cancelled" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error in cancel-request" });
  }
});


/* ========== PROFILE & SEARCH ========== */

app.get("/api/profile", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.json({ error: "Missing userId" });

    const user = await User.findOne({ numericId: userId }).lean();
    if (!user) return res.json({ error: "User not found" });

    const accepted = await FriendRequest.find({ status: "accepted" }).lean();

    const friends = new Set();
    let followers = 0;
    let following = 0;

    accepted.forEach((fr) => {
      if (fr.fromId === userId) {
        friends.add(fr.toId);
        following++;
      } else if (fr.toId === userId) {
        friends.add(fr.fromId);
        followers++;
      }
    });

    res.json({
      user: {
        id: user.numericId,
        username: user.username,
        login: user.login,
        profilePicUrl: user.profilePicUrl,
        createdAt: user.createdAt
      },
      stats: {
        followers,
        following,
        friends: friends.size
      }
    });
  } catch (err) {
    console.error(err);
    res.json({ error: "Server error in profile" });
  }
});

app.get("/api/profile/other", async (req, res) => {
  try {
    const viewerId = Number(req.query.viewerId);
    const profileId = Number(req.query.profileId);

    if (!viewerId || !profileId) {
      return res.json({ error: "Missing IDs" });
    }

    const users = await User.find().lean();
    const accepted = await FriendRequest.find({ status: "accepted" }).lean();

    const sn = buildSocialNetworkFromData(users, accepted);

    const idToUser = new Map();
    users.forEach(u => idToUser.set(u.numericId, u));

    const profileUser = idToUser.get(profileId);
    if (!profileUser) {
      return res.json({ error: "User not found" });
    }

    const viewerFriends = sn.adjacencyList.get(viewerId) || new Set();
    const profileFriends = sn.adjacencyList.get(profileId) || new Set();

    const mutualIds = [];
    for (const f of profileFriends) {
      if (viewerFriends.has(f)) mutualIds.push(f);
    }

    const mutual_friends = mutualIds.map(id => ({
      id,
      username: userDisplayName(idToUser.get(id))
    }));

    res.json({
      user: {
        id: profileUser.numericId,
        username: userDisplayName(profileUser),
        login: profileUser.login,
        createdAt: profileUser.createdAt
      },
      stats: {
        friends: profileFriends.size
      },
      mutual_friends
    });
  } catch (err) {
    console.error(err);
    res.json({ error: "Server error in other profile" });
  }
});


app.post("/api/profile/edit", async (req, res) => {
  try {
    const { userId, username, login, password } = req.body;
    if (!userId) return res.json({ success: false, message: "Missing userId" });

    const update = {};
    if (username) update.username = username;
    if (login) update.login = login;
    if (password) {
      update.passwordHash = await bcrypt.hash(password, 10);
    }

    const updated = await User.findOneAndUpdate(
      { numericId: userId },
      update,
      { new: true }
    );

    if (!updated) {
      return res.json({ success: false, message: "User not found" });
    }

    res.json({ success: true, user: updated, message: "Profile updated" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server error in edit profile" });
  }
});

app.get("/api/search", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    const q = (req.query.q || "").toLowerCase();

    const users = await User.find().lean();
    const accepted = await FriendRequest.find({ status: "accepted" }).lean();
    const sn = buildSocialNetworkFromData(users, accepted);

    const meFriends = sn.adjacencyList.get(userId) || new Set();

    const results = users
      .filter((u) => u.numericId !== userId)
      .filter((u) => {
        if (!q) return true;
        const name = (u.username || u.login || "").toLowerCase();
        return name.includes(q);
      })
      .map((u) => {
        const is_friend = meFriends.has(u.numericId);
        const uFriends = sn.adjacencyList.get(u.numericId) || new Set();
        let mutual = 0;
        for (const f of uFriends) {
          if (meFriends.has(f)) mutual++;
        }
        return {
          id: u.numericId,
          username: userDisplayName(u),
          is_friend,
          mutual_count: mutual
        };
      });

    res.json({ success: true, results });
  } catch (err) {
    console.error(err);
    res.json({ success: false, results: [] });
  }
});

/* ========== MESSAGES REST API ========== */

app.get("/api/messages", async (req, res) => {
  try {
    const userId = Number(req.query.userId);
    const peerId = Number(req.query.peerId);
    if (!userId || !peerId) {
      return res.json({ success: false, messages: [] });
    }

    const filter = {
      $or: [
        { fromId: userId, toId: peerId },
        { fromId: peerId, toId: userId }
      ]
    };

    const messages = await Message.find(filter).sort({ createdAt: 1 }).lean();
    res.json({ success: true, messages });
  } catch (err) {
    console.error(err);
    res.json({ success: false, messages: [] });
  }
});

/* ========== SOCKET.IO CHAT ========== */

io.on("connection", (socket) => {
  console.log("🔌 Socket connected", socket.id);

  socket.on("joinRoom", ({ userId, peerId }) => {
    if (!userId || !peerId) return;
    const a = Number(userId);
    const b = Number(peerId);
    const room = `chat-${Math.min(a, b)}-${Math.max(a, b)}`;
    socket.join(room);
  });

  socket.on("sendMessage", async (payload) => {
    try {
      const { fromId, toId, text } = payload;
      if (!fromId || !toId || !text) return;

      const msgDoc = await Message.create({
        fromId,
        toId,
        text
      });

      const a = Number(fromId);
      const b = Number(toId);
      const room = `chat-${Math.min(a, b)}-${Math.max(a, b)}`;

      io.to(room).emit("newMessage", {
        _id: msgDoc._id,
        fromId,
        toId,
        text,
        createdAt: msgDoc.createdAt
      });
    } catch (err) {
      console.error("Error in sendMessage:", err);
    }
  });

  socket.on("disconnect", () => {
    console.log("❌ Socket disconnected", socket.id);
  });
});

/* ========== START SERVER ========== */

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});