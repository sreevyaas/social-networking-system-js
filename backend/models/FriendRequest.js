const mongoose = require("mongoose");

const friendRequestSchema = new mongoose.Schema(
  {
    fromId: {
      type: Number,
      required: true
    },
    toId: {
      type: Number,
      required: true
    },
    status: {
      type: String,
      enum: ["pending", "accepted"],
      default: "pending"
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("FriendRequest", friendRequestSchema);
