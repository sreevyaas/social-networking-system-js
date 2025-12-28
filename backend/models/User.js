const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    numericId: {
      type: Number,
      unique: true,
      index: true
    },
    login: {
      type: String,
      unique: true,
      required: true
    },
    passwordHash: {
      type: String,
      required: true
    },
    username: {
      type: String
    },
    profilePicUrl: {
      type: String,
      default: ""
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
