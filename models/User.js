const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'নাম আবশ্যক'],
      trim: true,
    },
    machineName: {
      type: String,
      trim: true,
      default: 'ডিপ মেশিন সেচ ও হিসাব',
    },
    phone: {
      type: String,
      required: [true, 'মোবাইল নম্বর আবশ্যক'],
      unique: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    viewerPassword: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
