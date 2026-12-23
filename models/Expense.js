const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    category: {
      type: String,
      enum: ['ড্রাইভার', 'বিদ্যুৎ', 'মেরামত', 'অন্যান্য'],
      required: [true, 'খরচের ধরন আবশ্যক'],
    },
    amount: {
      type: Number,
      required: [true, 'খরচের পরিমাণ আবশ্যক'],
      min: [0, 'পরিমাণ ০ বা তার বেশি হতে হবে'],
    },
    date: {
      type: String,
      default: () => new Date().toISOString().split('T')[0],
    },
    season: {
      type: String,
      trim: true,
      default: 'বোরো ২০২৬',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Expense', expenseSchema);
