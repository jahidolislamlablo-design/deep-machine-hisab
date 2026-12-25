require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');

const User = require('./models/User');
const Farmer = require('./models/Farmer');
const Expense = require('./models/Expense');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(derived, 'hex'));
}

function getUserFilter(req) {
  if (!req.user || !req.user.userId || req.user.userId === 'legacy-admin') {
    return { $or: [{ userId: null }, { userId: { $exists: false } }] };
  }
  return { userId: req.user.userId };
}

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'deep-machine-secret-key';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';
const VIEWER_PASSWORD = process.env.VIEWER_PASSWORD || '';

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', apiLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'অতিরিক্ত লগইন চেষ্টা করা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।' },
});

// Auth Middleware
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'অনুমতি নেই। অনুগ্রহ করে লগইন করুন।' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'সেশন মেয়াদোত্তীর্ণ হয়েছে। আবার লগইন করুন।' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'শুধুমাত্র অ্যাডমিন পরিবর্তন করতে পারবেন।' });
  }
  next();
}

// Health Check (for Render)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  });
});

// Register
app.post('/api/auth/register', authLimiter, async (req, res) => {
  try {
    const { name, machineName, phone, password } = req.body;
    if (!name || !phone || !password) {
      return res.status(400).json({ error: 'নাম, মোবাইল নম্বর এবং পাসওয়ার্ড দিন।' });
    }
    const existing = await User.findOne({ phone: phone.trim() });
    if (existing) {
      return res.status(400).json({ error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।' });
    }
    const user = await User.create({
      name: name.trim(),
      machineName: (machineName || '').trim() || 'ডিপ মেশিন সেচ ও হিসাব',
      phone: phone.trim(),
      passwordHash: hashPassword(password),
    });
    const token = jwt.sign({ userId: user._id.toString(), role: 'admin' }, JWT_SECRET, { expiresIn: '30d' });
    res.status(201).json({
      token,
      role: 'admin',
      user: { name: user.name, machineName: user.machineName, phone: user.phone },
    });
  } catch (err) {
    res.status(500).json({ error: 'অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে।' });
  }
});

// Login
app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!password) {
      return res.status(401).json({ error: 'পাসওয়ার্ড লিখুন।' });
    }

    // Legacy single-admin login (if phone is empty or 'admin')
    if (!phone || phone.trim().toLowerCase() === 'admin') {
      let role = null;
      if (password === ADMIN_PASSWORD) {
        role = 'admin';
      } else if (VIEWER_PASSWORD && password === VIEWER_PASSWORD) {
        role = 'viewer';
      }
      if (role) {
        const token = jwt.sign({ userId: 'legacy-admin', role }, JWT_SECRET, { expiresIn: '30d' });
        return res.json({
          token,
          role,
          isSuperAdmin: role === 'admin',
          user: { name: 'অ্যাডমিন', machineName: 'ডিপ মেশিন সেচ ও হিসাব', phone: 'admin' },
        });
      }
      return res.status(401).json({ error: 'ভুল মোবাইল নম্বর বা পাসওয়ার্ড!' });
    }

    const user = await User.findOne({ phone: phone.trim() });
    if (!user) {
      // Check if logging in as a farmer_viewer (phone === password)
      if (phone.trim() === password.trim()) {
        const farmer = await Farmer.findOne({ phone: phone.trim() }).sort({ createdAt: -1 });
        if (farmer) {
          const ownerId = farmer.userId ? farmer.userId.toString() : 'legacy-admin';
          const token = jwt.sign(
            { userId: ownerId, role: 'farmer_viewer', farmerPhone: farmer.phone },
            JWT_SECRET,
            { expiresIn: '30d' }
          );
          return res.json({
            token,
            role: 'farmer_viewer',
            user: { name: farmer.name, machineName: 'কৃষকদের তথ্য', phone: farmer.phone },
          });
        }
      }
      return res.status(401).json({ error: 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।' });
    }

    let role = null;
    if (verifyPassword(password, user.passwordHash)) {
      role = 'admin';
    } else if (user.viewerPassword && password === user.viewerPassword) {
      role = 'viewer';
    } else {
      return res.status(401).json({ error: 'ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।' });
    }

    const token = jwt.sign({ userId: user._id.toString(), role }, JWT_SECRET, { expiresIn: '30d' });
    res.json({
      token,
      role,
      user: { name: user.name, machineName: user.machineName, phone: user.phone },
    });
  } catch (err) {
    res.status(500).json({ error: 'লগইন করতে সমস্যা হয়েছে।' });
  }
});

// Set Viewer Password (for registered users)
app.post('/api/auth/viewer-password', requireAuth, requireAdmin, async (req, res) => {
  try {
    if (!req.user.userId || req.user.userId === 'legacy-admin') {
      return res.status(400).json({ error: 'অ্যাডমিন অ্যাকাউন্টের ভিউয়ার পাসওয়ার্ড Render Environment থেকে সেট করা হয়।' });
    }
    const viewerPassword = (req.body.viewerPassword || '').trim();
    await User.findByIdAndUpdate(req.user.userId, { viewerPassword });
    res.json({ message: viewerPassword ? 'ভিউয়ার পাসওয়ার্ড সেট করা হয়েছে।' : 'ভিউয়ার পাসওয়ার্ড বন্ধ করা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'ভিউয়ার পাসওয়ার্ড সেভ করা যায়নি।' });
  }
});

// Change Login & Viewer Password (for registered users)
app.post('/api/auth/change-password', requireAuth, requireAdmin, async (req, res) => {
  try {
    if (!req.user.userId || req.user.userId === 'legacy-admin') {
      return res.status(400).json({ error: 'মূল অ্যাডমিনের পাসওয়ার্ড Render Environment থেকে পরিবর্তন করতে হবে।' });
    }
    const { loginPassword, viewerPassword } = req.body;
    const update = {};
    if (loginPassword && loginPassword.trim()) {
      update.passwordHash = hashPassword(loginPassword.trim());
    }
    if (viewerPassword !== undefined) {
      update.viewerPassword = viewerPassword.trim();
    }
    await User.findByIdAndUpdate(req.user.userId, update);
    res.json({ message: 'পাসওয়ার্ড আপডেট করা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'পাসওয়ার্ড আপডেট করা যায়নি।' });
  }
});

// Delete Own Account & Related Data
app.delete('/api/auth/account', requireAuth, requireAdmin, async (req, res) => {
  try {
    if (!req.user.userId || req.user.userId === 'legacy-admin') {
      return res.status(400).json({ error: 'লিগ্যাসি অ্যাডমিন অ্যাকাউন্ট ডিলিট করা যাবে না।' });
    }
    const userId = req.user.userId;
    await Promise.all([
      Farmer.deleteMany({ userId }),
      Expense.deleteMany({ userId }),
      User.findByIdAndDelete(userId),
    ]);
    res.json({ message: 'অ্যাকাউন্ট ও সংশ্লিষ্ট সব ডেটা ডিলিট করা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'অ্যাকাউন্ট ডিলিট করা যায়নি।' });
  }
});

function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.userId !== 'legacy-admin' || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'শুধুমাত্র মূল অ্যাডমিনের জন্য অনুমতি রয়েছে।' });
  }
  next();
}

// Admin: List all users
app.get('/api/admin/users', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const users = await User.find({}, '-passwordHash').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'ইউজার তালিকা লোড করা যায়নি।' });
  }
});

// Admin: Update a user
app.put('/api/admin/users/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const { name, machineName, phone, viewerPassword, password } = req.body;
    const update = {};
    if (name !== undefined) update.name = name.trim();
    if (machineName !== undefined) update.machineName = machineName.trim();
    if (phone !== undefined) update.phone = phone.trim();
    if (viewerPassword !== undefined) update.viewerPassword = viewerPassword.trim();
    if (password && password.trim()) {
      update.passwordHash = hashPassword(password.trim());
    }
    const updated = await User.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
      select: '-passwordHash',
    });
    if (!updated) return res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
    res.json(updated);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট আছে।' });
    }
    res.status(500).json({ error: 'ইউজার আপডেট করা যায়নি।' });
  }
});

// Admin: Delete a user and their data
app.delete('/api/admin/users/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const userId = req.params.id;
    const deleted = await User.findByIdAndDelete(userId);
    if (!deleted) return res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
    await Promise.all([
      Farmer.deleteMany({ userId }),
      Expense.deleteMany({ userId }),
    ]);
    res.json({ message: 'ইউজার ও সংশ্লিষ্ট সব ডেটা ডিলিট করা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'ইউজার ডিলিট করা যায়নি।' });
  }
});

// Dashboard Summary
app.get('/api/summary', requireAuth, async (req, res) => {
  if (req.user.role === 'farmer_viewer') {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  try {
    const { season } = req.query;
    const filter = { ...getUserFilter(req) };
    if (season && season !== 'সব') filter.season = season;

    const farmers = await Farmer.find(filter);
    const expenses = await Expense.find(filter);

    const totalKatha = farmers.reduce((sum, f) => sum + (f.katha || 0), 0);
    const totalBill = farmers.reduce((sum, f) => sum + (f.totalBill || 0), 0);
    const totalPaid = farmers.reduce((sum, f) => sum + (f.paidAmount || 0), 0);
    const totalDue = farmers.reduce((sum, f) => sum + (f.dueAmount || 0), 0);

    const totalExpense = expenses.reduce((sum, e) => sum + (e.amount || 0), 0);
    const expenseByCategory = {
      ড্রাইভার: 0,
      বিদ্যুৎ: 0,
      মেরামত: 0,
      অন্যান্য: 0,
    };
    expenses.forEach((e) => {
      if (expenseByCategory[e.category] !== undefined) {
        expenseByCategory[e.category] += e.amount || 0;
      }
    });

    res.json({
      farmerCount: farmers.length,
      totalKatha,
      totalBill,
      totalPaid,
      totalDue,
      totalExpense,
      netCash: totalPaid - totalExpense,
      expenseByCategory,
    });
  } catch (err) {
    res.status(500).json({ error: 'হিসাব লোড করতে সমস্যা হয়েছে।' });
  }
});

// Farmers CRUD
app.get('/api/farmers', requireAuth, async (req, res) => {
  try {
    const { season, search, onlyDue } = req.query;
    const filter = { ...getUserFilter(req) };
    if (season && season !== 'সব') filter.season = season;
    if (onlyDue === 'true') filter.dueAmount = { $gt: 0 };
    if (search) {
      const safeSearch = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safeSearch, $options: 'i' } },
        { phone: { $regex: safeSearch, $options: 'i' } },
      ];
    }
    const farmers = await Farmer.find(filter).sort({ createdAt: -1 });
    if (req.user.role === 'farmer_viewer') {
      const masked = farmers.map((f) => {
        const obj = f.toObject();
        if (obj.phone !== req.user.farmerPhone) {
          obj.paidAmount = null;
          obj.dueAmount = null;
          obj.isMasked = true;
        } else {
          obj.isOwnFarmer = true;
        }
        return obj;
      });
      const own = masked.filter((f) => f.isOwnFarmer);
      const others = masked.filter((f) => !f.isOwnFarmer);
      return res.json([...own, ...others]);
    }
    res.json(farmers);
  } catch (err) {
    res.status(500).json({ error: 'কৃষকদের তালিকা লোড করতে সমস্যা হয়েছে।' });
  }
});

app.post('/api/farmers', requireAuth, requireAdmin, async (req, res) => {
  try {
    const data = { ...req.body };
    if (req.user.userId && req.user.userId !== 'legacy-admin') {
      data.userId = req.user.userId;
    }
    const farmer = new Farmer(data);
    await farmer.save();
    res.status(201).json(farmer);
  } catch (err) {
    res.status(400).json({ error: err.message || 'কৃষকের তথ্য সংরক্ষণ করা যায়নি।' });
  }
});

app.put('/api/farmers/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const farmer = await Farmer.findById(req.params.id);
    if (!farmer) return res.status(404).json({ error: 'কৃষক পাওয়া যায়নি।' });

    Object.assign(farmer, req.body);
    await farmer.save();
    res.json(farmer);
  } catch (err) {
    res.status(400).json({ error: err.message || 'আপডেট করা যায়নি।' });
  }
});

app.post('/api/farmers/:id/pay', requireAuth, requireAdmin, async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'সঠিক টাকার পরিমাণ দিন।' });
    }
    const farmer = await Farmer.findById(req.params.id);
    if (!farmer) return res.status(404).json({ error: 'কৃষক পাওয়া যায়নি।' });

    farmer.paidAmount = (farmer.paidAmount || 0) + amount;
    await farmer.save();
    res.json(farmer);
  } catch (err) {
    res.status(400).json({ error: 'টাকা জমা করা যায়নি।' });
  }
});

app.delete('/api/farmers/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const deleted = await Farmer.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'কৃষক পাওয়া যায়নি।' });
    res.json({ message: 'সফলভাবে মুছে ফেলা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'মুছে ফেলতে সমস্যা হয়েছে।' });
  }
});

// Expenses CRUD
app.get('/api/expenses', requireAuth, async (req, res) => {
  if (req.user.role === 'farmer_viewer') {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  try {
    const { season, category } = req.query;
    const filter = { ...getUserFilter(req) };
    if (season && season !== 'সব') filter.season = season;
    if (category && category !== 'সব') filter.category = category;
    const expenses = await Expense.find(filter).sort({ date: -1, createdAt: -1 });
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: 'খরচের তালিকা লোড করতে সমস্যা হয়েছে।' });
  }
});

app.post('/api/expenses', requireAuth, requireAdmin, async (req, res) => {
  try {
    const data = { ...req.body };
    if (req.user.userId && req.user.userId !== 'legacy-admin') {
      data.userId = req.user.userId;
    }
    const expense = new Expense(data);
    await expense.save();
    res.status(201).json(expense);
  } catch (err) {
    res.status(400).json({ error: err.message || 'খরচ সংরক্ষণ করা যায়নি।' });
  }
});

app.put('/api/expenses/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const expense = await Expense.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!expense) return res.status(404).json({ error: 'খরচের তথ্য পাওয়া যায়নি।' });
    res.json(expense);
  } catch (err) {
    res.status(400).json({ error: err.message || 'খরচ আপডেট করা যায়নি।' });
  }
});

app.delete('/api/expenses/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const deleted = await Expense.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'খরচের তথ্য পাওয়া যায়নি।' });
    res.json({ message: 'খরচ মুছে ফেলা হয়েছে।' });
  } catch (err) {
    res.status(500).json({ error: 'খরচ মুছে ফেলতে সমস্যা হয়েছে।' });
  }
});

// Fallback to index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Connect to MongoDB and start server
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.warn('⚠️ MONGO_URI সেট করা নেই! .env ফাইলে MONGO_URI দিন।');
} else {
  mongoose
    .connect(MONGO_URI)
    .then(() => console.log('✅ MongoDB কানেক্ট হয়েছে'))
    .catch((err) => console.error('❌ MongoDB কানেকশন এরর:', err.message));
}

app.listen(PORT, () => {
  console.log(`🚀 সার্ভার চলছে: http://localhost:${PORT}`);
});
