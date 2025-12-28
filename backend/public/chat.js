const socket = io();

function getUserIdFromQuery() {
  const params = new URLSearchParams(window.location.search);
  return Number(params.get("userId"));
}
const userId = getUserIdFromQuery();

let activePeerId = null;
let activePeerName = "";

const chatFriendsList = document.getElementById("chatFriendsList");
const chatWindow = document.getElementById("chatWindow");
const chatUserChip = document.getElementById("chatUserChip");
const activePeerChip = document.getElementById("activePeerChip");
const activePeerNameEl = document.getElementById("activePeerName");
const inputEl = document.getElementById("chatMessageInput");
const sendBtn = document.getElementById("sendMessageBtn");

// sidebar nav links back to home with section
function goHome(section) {
  window.location.href = `home.html?userId=${userId}` + (section ? `#${section}` : "");
}
document.getElementById("dashNav").onclick = () => goHome();
document.getElementById("notifNav").onclick = () => goHome("notifications");
document.getElementById("searchNav").onclick = () => goHome("search");
document.getElementById("profileNav").onclick = () => goHome("profile");
document.getElementById("editProfileNav").onclick = () => goHome("edit-profile");

// load friends for chat list
async function loadFriendsForChat() {
  const res = await fetch(`/api/home?userId=${userId}`);
  const data = await res.json();
  if (data.error) {
    alert(data.error);
    return;
  }
  chatUserChip.innerText = data.user.username + " · Chat mode";

  chatFriendsList.innerHTML = "";
  if (!data.friends.length) {
    chatFriendsList.innerHTML = '<span class="user-meta">No friends yet.</span>';
  } else {
    data.friends.forEach((f) => {
      const div = document.createElement("div");
      div.className = "chat-list-item";
      div.onclick = () => selectPeer(f.id, f.username);

      const left = document.createElement("div");
      left.className = "chat-list-main";
      left.innerHTML =
        `<div class="chat-list-name">${f.username}</div>` +
        `<div class="chat-list-sub">ID: ${f.id}</div>`;

      div.appendChild(left);
      chatFriendsList.appendChild(div);
    });
  }
}

function selectPeer(peerId, peerName) {
  activePeerId = peerId;
  activePeerName = peerName;
  activePeerNameEl.innerText = `Chat with ${peerName}`;
  activePeerChip.innerText = `Talking to ${peerName}`;
  inputEl.disabled = false;
  sendBtn.disabled = false;
  chatWindow.innerHTML = "";

  socket.emit("joinRoom", { userId, peerId });
  loadMessages();
}

// load old messages
async function loadMessages() {
  if (!activePeerId) return;
  const res = await fetch(`/api/messages?userId=${userId}&peerId=${activePeerId}`);
  const data = await res.json();
  if (!data.success) return;
  chatWindow.innerHTML = "";
  data.messages.forEach((msg) => renderMessage(msg));
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function renderMessage(msg) {
  const isMine = msg.fromId === userId;
  const wrapper = document.createElement("div");
  wrapper.className = "chat-bubble " + (isMine ? "mine" : "theirs");

  const meta = document.createElement("div");
  meta.className = "chat-meta";
  const senderName = isMine ? "You" : activePeerName || `User ${msg.fromId}`;
  const time = new Date(msg.createdAt || Date.now()).toLocaleTimeString();
  meta.innerText = `${senderName} • ${time}`;

  const text = document.createElement("div");
  text.innerText = msg.text;

  wrapper.appendChild(meta);
  wrapper.appendChild(text);
  chatWindow.appendChild(wrapper);
}

// send message
sendBtn.addEventListener("click", () => {
  const text = inputEl.value.trim();
  if (!text || !activePeerId) return;

  socket.emit("sendMessage", {
    fromId: userId,
    toId: activePeerId,
    text
  });

  inputEl.value = "";
});

inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sendBtn.click();
  }
});

socket.on("newMessage", (msg) => {
  if (
    (msg.fromId === userId && msg.toId === activePeerId) ||
    (msg.toId === userId && msg.fromId === activePeerId)
  ) {
    renderMessage(msg);
    chatWindow.scrollTop = chatWindow.scrollHeight;
  }
});

// init
loadFriendsForChat();
