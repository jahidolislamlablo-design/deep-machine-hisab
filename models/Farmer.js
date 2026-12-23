const mongoose = require('mongoose');

const farmerSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    name: {
      type: String,
      required: [true, 'কৃষকের নাম আবশ্যক'],
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    katha: {
      type: Number,
      required: [true, 'জমির পরিমাণ (কাঠা) আবশ্যক'],
      min: [0, 'জমির পরিমাণ ০ বা তার বেশি হতে হবে'],
    },
    ratePerKatha: {
      type: Number,
      required: [true, 'প্রতি কাঠার রেট আবশ্যক'],
      min: [0, 'রেট ০ বা তার বেশি হতে হবে'],
    },
    totalBill: {
      type: Number,
      required: true,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    dueAmount: {
      type: Number,
      default: 0,
    },
    season: {
      type: String,
      trim: true,
      default: 'বোরো ২০২৬',
    },
    date: {
      type: String,
      default: () => new Date().toISOString().split('T')[0],
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

farmerSchema.pre('validate', function (next) {
  const katha = Number(this.katha) || 0;
  const rate = Number(this.ratePerKatha) || 0;
  const paid = Number(this.paidAmount) || 0;
  this.totalBill = Math.round(katha * rate);
  this.dueAmount = Math.max(0, this.totalBill - paid);
  next();
});

module.exports = mongoose.model('Farmer', farmerSchema);
