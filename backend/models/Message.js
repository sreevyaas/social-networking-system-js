const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
  {
    fromId: { type: Number, required: true },
    toId: { type: Number, required: true },
    text: { type: String, required: true },
    imageUrl: { type: String, default: "" }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Message", messageSchema);
