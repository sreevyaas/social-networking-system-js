// backend/logic/socialNetwork.js

class SocialNetwork {
  constructor() {
    this.parent = [];
    this.size = [];
    this.adjacencyList = new Map(); // userId -> Set of friends
    this.userNames = new Map();     // userId -> name
    this.nextUserId = 0;
  }

  _ensureSize(n) {
    while (this.parent.length <= n) {
      const i = this.parent.length;
      this.parent.push(i);
      this.size.push(1);
    }
  }

  addUser(userId, name) {
    this._ensureSize(userId);
    if (!this.userNames.has(userId)) {
      this.userNames.set(userId, name);
      this.adjacencyList.set(userId, new Set());
      this.nextUserId = Math.max(this.nextUserId, userId + 1);
    }
  }

  find(x) {
    if (x < 0 || x >= this.parent.length) return -1;
    if (this.parent[x] !== x) {
      this.parent[x] = this.find(this.parent[x]);
    }
    return this.parent[x];
  }

  unionSets(x, y) {
    const rootX = this.find(x);
    const rootY = this.find(y);
    if (rootX === rootY || rootX === -1 || rootY === -1) return;
    if (this.size[rootX] < this.size[rootY]) {
      this.parent[rootX] = rootY;
      this.size[rootY] += this.size[rootX];
    } else {
      this.parent[rootY] = rootX;
      this.size[rootX] += this.size[rootY];
    }
  }

  rebuildDSU() {
    for (let i = 0; i < this.nextUserId; i++) {
      this.parent[i] = i;
      this.size[i] = 1;
    }
    for (const [u, neighbors] of this.adjacencyList.entries()) {
      for (const v of neighbors) {
        if (u < v) {
          this.unionSets(u, v);
        }
      }
    }
  }

  addFriendship(u, v) {
    if (!this.userNames.has(u) || !this.userNames.has(v)) return false;
    if (u === v) return false;
    if (!this.adjacencyList.has(u)) this.adjacencyList.set(u, new Set());
    if (!this.adjacencyList.has(v)) this.adjacencyList.set(v, new Set());
    if (this.adjacencyList.get(u).has(v)) return false;
    this.adjacencyList.get(u).add(v);
    this.adjacencyList.get(v).add(u);
    this.unionSets(u, v);
    return true;
  }

  removeFriendship(u, v) {
    if (!this.userNames.has(u) || !this.userNames.has(v)) return false;
    if (!this.adjacencyList.get(u)?.has(v)) return false;
    this.adjacencyList.get(u).delete(v);
    this.adjacencyList.get(v).delete(u);
    this.rebuildDSU();
    return true;
  }

  getMutualFriends(u, v) {
    const res = [];
    if (!this.userNames.has(u) || !this.userNames.has(v)) return res;
    const f1 = this.adjacencyList.get(u) || new Set();
    const f2 = this.adjacencyList.get(v) || new Set();
    for (const f of f1) {
      if (f2.has(f)) res.push(f);
    }
    return res;
  }

  suggestFriends(userId, maxSuggestions = 5) {
    const suggestions = [];
    if (!this.userNames.has(userId)) return suggestions;

    const friendsOfFriendsCount = new Map();
    const bfsQueue = [];
    const visited = new Set();

    visited.add(userId);
    const directFriends = this.adjacencyList.get(userId) || new Set();
    for (const df of directFriends) {
      visited.add(df);
      bfsQueue.push(df);
    }

    while (bfsQueue.length > 0) {
      const current = bfsQueue.shift();
      const neighbors = this.adjacencyList.get(current) || new Set();
      for (const fof of neighbors) {
        if (!visited.has(fof)) {
          friendsOfFriendsCount.set(fof, (friendsOfFriendsCount.get(fof) || 0) + 1);
        }
      }
    }

    const arr = [];
    for (const [id, cnt] of friendsOfFriendsCount.entries()) {
      arr.push({ id, cnt });
    }
    arr.sort((a, b) => b.cnt - a.cnt);

    for (let i = 0; i < Math.min(maxSuggestions, arr.length); i++) {
      suggestions.push(arr[i].id);
    }
    return suggestions;
  }

  getGroupStatistics() {
    const groups = new Map();
    for (let i = 0; i < this.nextUserId; i++) {
      if (this.userNames.has(i)) {
        const root = this.find(i);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(i);
      }
    }
    let maxSize = 0;
    for (const g of groups.values()) {
      if (g.length > maxSize) maxSize = g.length;
    }
    return {
      totalGroups: groups.size,
      largestGroupSize: maxSize,
      groups
    };
  }

  getUserInfo(userId) {
    if (!this.userNames.has(userId)) return null;
    const friendsSet = this.adjacencyList.get(userId) || new Set();
    const groupSize = this.size[this.find(userId)];
    return {
      name: this.userNames.get(userId),
      id: userId,
      numFriends: friendsSet.size,
      groupSize,
      friends: Array.from(friendsSet)
    };
  }
}

function buildSocialNetworkFromData(users, acceptedFriendships) {
  const sn = new SocialNetwork();
  let maxId = 0;

  for (const u of users) {
    const id = u.numericId;
    maxId = Math.max(maxId, id);
    sn.addUser(id, u.username || u.login || `User ${id}`);
  }

  sn._ensureSize(maxId);

  for (const fr of acceptedFriendships) {
    sn.addFriendship(fr.fromId, fr.toId);
  }

  sn.rebuildDSU();
  return sn;
}

module.exports = {
  SocialNetwork,
  buildSocialNetworkFromData
};
