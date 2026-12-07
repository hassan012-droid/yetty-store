import 'dotenv/config'
import crypto from 'node:crypto'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Cart, Order, PasswordResetToken, Product, User } from './models.js'

const app = express()
const port = Number(process.env.PORT || 4000)
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173'
const jwtSecret = process.env.JWT_SECRET
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '7d'
const mongoUri = process.env.MONGODB_URI

if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters. Set a random secret in the backend .env file.')
if (!mongoUri) throw new Error('MONGODB_URI is required. Set it in the backend .env file.')

app.use(express.static('dist'))
app.use(helmet())
app.use(cors({ origin: clientOrigin, credentials: true }))
app.use(express.json({ limit: '1mb' }))

const seedProducts = [
  { _id: 'men-solid-leather-backpack', name: 'MEN SOLID LEATHER BACKPACK', category: 'Backpacks', price: 28000, oldPrice: 32000, stock: 37, badge: '' },
  { _id: 'solid-leather-toiletry-pouch-for-men', name: 'SOLID LEATHER TOILETRY POUCH FOR MEN', category: 'Toiletry Pouches', price: 7500, oldPrice: 10000, stock: 37, badge: '' },
  { _id: 'multifunctional-cross-bag-unisex', name: 'MULTIFUNCTIONAL CROSS BAG (UNISEX)', category: 'Cross Bags', price: 7000, oldPrice: null, stock: 37, badge: '' },
  { _id: 'laptop-tote-bag', name: 'LAPTOP TOTE BAG', category: 'Laptop Bags', price: 16500, oldPrice: 20000, stock: 37, badge: '' },
  { _id: 'true-leather-men-wallet', name: 'TRUE LEATHER MEN WALLET', category: 'Wallets', price: 7500, oldPrice: null, stock: 37, badge: '' },
  { _id: 'solid-hand-bag-work-structure', name: 'SOLID HAND BAG (WORK STRUCTURE)', category: 'Hand Bags', price: 15500, oldPrice: 20000, stock: 37, badge: '' },
  { _id: 'solid-unisex-work-structured-laptop-bag', name: 'SOLID UNISEX WORK STRUCTURED LAPTOP BAG', category: 'Tote Bags', price: 26500, oldPrice: 30000, stock: 37, badge: '' },
  { _id: 'guoluolan-mini-bag', name: 'GUOLUOLAN MINI BAG', category: 'Aceminies Collections', price: 10500, oldPrice: 14000, stock: 37, badge: '' },
  { _id: 'gym-bag', name: 'GYM BAG', category: 'Gym Bags', price: 7000, oldPrice: null, stock: 37, badge: 'Best seller' },
  { _id: 'men-clipper-toiletry-pouch', name: 'MEN CLIPPER/TOILETRY POUCH', category: 'Toiletry Pouches', price: 6500, oldPrice: 10000, stock: 37, badge: '' },
  { _id: 'heavyduty-backpack-traveling-backpack', name: 'HEAVYDUTY BACKPACK TRAVELING BACKPACK', category: 'Backpacks', price: 30000, oldPrice: 38000, stock: 37, badge: '' },
  { _id: 'stylish-hobo-bag', name: 'STYLISH HOBO BAG', category: 'Boho Bags', price: 14000, oldPrice: 18000, stock: 37, badge: '' },
]

const uid = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`
const serializeUser = (user) => ({
  id: String(user._id),
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt,
})
const signToken = (user) => jwt.sign(
  { sub: String(user._id), email: user.email, role: user.role },
  jwtSecret,
  { expiresIn: jwtExpiresIn },
)
const tokenFrom = (req) => req.headers.authorization?.startsWith('Bearer ')
  ? req.headers.authorization.slice(7)
  : null

async function optionalAuth(req, _res, next) {
  const token = tokenFrom(req)
  if (!token) return next()
  let payload
  try {
    payload = jwt.verify(token, jwtSecret)
  } catch {
    req.user = null
    return next()
  }
  req.user = await User.findById(payload.sub)
  next()
}

async function requireAuth(req, res, next) {
  const token = tokenFrom(req)
  if (!token) return res.status(401).json({ message: 'Authentication required' })
  let payload
  try {
    payload = jwt.verify(token, jwtSecret)
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' })
  }
  req.user = await User.findById(payload.sub)
  if (!req.user) return res.status(401).json({ message: 'Account no longer exists' })
  next()
}

function cartOwner(req) {
  if (req.user) return { ownerKey: `user:${req.user.id}`, userId: req.user._id }
  const sessionId = req.header('x-session-id')
  if (sessionId && sessionId.length <= 128) return { ownerKey: `session:${sessionId}`, userId: null }
  return null
}

async function getOrCreateCart(req) {
  const owner = cartOwner(req)
  if (!owner) throw new Error('Session or authentication required')
  return Cart.findOneAndUpdate(
    { ownerKey: owner.ownerKey },
    { $setOnInsert: { ownerKey: owner.ownerKey, userId: owner.userId, items: [] } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )
}

function cartSummary(cart) {
  return {
    items: cart.items,
    itemCount: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0),
  }
}

app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'unavailable',
    database: connected ? 'mongodb' : 'disconnected',
    service: 'yetty-store-api',
  })
})

app.get('/api/products', async (req, res, next) => {
  try {
    const query = {}
    if (req.query.search) query.name = { $regex: String(req.query.search), $options: 'i' }
    if (req.query.category) query.category = { $regex: `^${String(req.query.category)}$`, $options: 'i' }
    let products = Product.find(query)
    if (req.query.sort === 'price-low') products = products.sort({ price: 1 })
    if (req.query.sort === 'price-high') products = products.sort({ price: -1 })
    const items = await products.lean()
    res.json({ items, total: items.length })
  } catch (error) {
    next(error)
  }
})

app.get('/api/products/:id', async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id).lean()
    if (!product) return res.status(404).json({ message: 'Product not found' })
    res.json(product)
  } catch (error) {
    next(error)
  }
})

const signupSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(72),
  referralCode: z.string().trim().optional(),
})

app.post('/api/auth/signup', async (req, res, next) => {
  try {
    const body = signupSchema.parse(req.body)
    const user = await User.create({
      fullName: body.fullName,
      email: body.email,
      passwordHash: await bcrypt.hash(body.password, 12),
      referralCode: body.referralCode || null,
    })
    res.status(201).json({ user: serializeUser(user), token: signToken(user) })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'An account with this email already exists' })
    next(error)
  }
})

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const body = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1) }).parse(req.body)
    const user = await User.findOne({ email: body.email })
    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return res.status(401).json({ message: 'Invalid email or password' })
    }
    res.json({ user: serializeUser(user), token: signToken(user) })
  } catch (error) {
    next(error)
  }
})

app.post('/api/auth/logout', (_req, res) => res.json({ message: 'Signed out successfully' }))

app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: serializeUser(req.user) }))

app.post('/api/auth/forgot-password', async (req, res, next) => {
  try {
    const body = z.object({ email: z.string().email().toLowerCase() }).parse(req.body)
    const user = await User.findOne({ email: body.email })
    if (user) {
      const token = crypto.randomBytes(32).toString('hex')
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
      await PasswordResetToken.create({ userId: user._id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60 * 1000) })
      console.warn('Password reset requested; configure an email provider to deliver the reset token.')
    }
    res.json({ message: 'If the email exists, a reset link will be sent.' })
  } catch (error) {
    next(error)
  }
})

app.post('/api/auth/reset-password', async (req, res, next) => {
  try {
    const body = z.object({ token: z.string().min(1), password: z.string().min(8).max(72) }).parse(req.body)
    const tokenHash = crypto.createHash('sha256').update(body.token).digest('hex')
    const reset = await PasswordResetToken.findOne({ tokenHash, expiresAt: { $gt: new Date() } })
    if (!reset) return res.status(400).json({ message: 'Reset link is invalid or expired' })
    const passwordHash = await bcrypt.hash(body.password, 12)
    await User.findByIdAndUpdate(reset.userId, { passwordHash })
    await reset.deleteOne()
    res.json({ message: 'Password reset successfully' })
  } catch (error) {
    next(error)
  }
})

app.use(optionalAuth)

app.get('/api/cart', async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(req)
    res.json({ ...cartSummary(cart), updatedAt: cart.updatedAt })
  } catch (error) {
    next(error)
  }
})

app.put('/api/cart/items/:productId', async (req, res, next) => {
  try {
    const body = z.object({ quantity: z.number().int().min(0).max(99) }).parse(req.body)
    const product = await Product.findById(req.params.productId).lean()
    if (!product) return res.status(404).json({ message: 'Product not found' })
    if (body.quantity > product.stock) return res.status(400).json({ message: 'Requested quantity exceeds stock' })
    const cart = await getOrCreateCart(req)
    const existingIndex = cart.items.findIndex((item) => item.productId === product._id)
    if (body.quantity === 0) {
      if (existingIndex >= 0) cart.items.splice(existingIndex, 1)
    } else if (existingIndex >= 0) {
      cart.items[existingIndex].quantity = body.quantity
    } else {
      cart.items.push({ productId: product._id, name: product.name, price: product.price, quantity: body.quantity })
    }
    await cart.save()
    res.json(cartSummary(cart))
  } catch (error) {
    next(error)
  }
})

app.delete('/api/cart', async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(req)
    cart.items = []
    await cart.save()
    res.json(cartSummary(cart))
  } catch (error) {
    next(error)
  }
})

const orderSchema = z.object({
  fullName: z.string().trim().min(2),
  phone: z.string().trim().min(7).max(24),
  address: z.string().trim().min(5),
})

app.post('/api/orders', async (req, res, next) => {
  try {
    const body = orderSchema.parse(req.body)
    const cart = await getOrCreateCart(req)
    if (!cart.items.length) return res.status(400).json({ message: 'Cart is empty' })
    const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    const orderNumber = `CF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    const order = await Order.create({
      orderNumber,
      customer: body,
      userId: req.user?._id || null,
      items: cart.items.map((item) => item.toObject()),
      subtotal,
      status: 'Paid',
    })
    cart.items = []
    await cart.save()
    res.status(201).json(order)
  } catch (error) {
    next(error)
  }
})

app.post('/api/orders/track', async (req, res, next) => {
  try {
    const body = z.object({ orderNumber: z.string().trim().min(3), phone: z.string().trim().min(4) }).parse(req.body)
    const order = await Order.findOne({
      orderNumber: body.orderNumber,
      'customer.phone': { $regex: `${body.phone.slice(-4)}$` },
    }).select('orderNumber status subtotal createdAt')
    if (!order) return res.status(404).json({ message: 'Order not found. Check the order number and phone number.' })
    res.json(order)
  } catch (error) {
    next(error)
  }
})

app.use((error, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: 'Validation failed', issues: error.flatten().fieldErrors })
  }
  console.error(error)
  res.status(500).json({ message: 'Internal server error' })
})

async function start() {
  await mongoose.connect(mongoUri)
  await Promise.all(seedProducts.map(({ _id, ...product }) => Product.updateOne(
    { _id },
    { $setOnInsert: product },
    { upsert: true },
  )))
  app.listen(port, () => {
    console.log(`Yetty Store API listening on http://localhost:${port}`)
  })
}

start().catch((error) => {
  console.error('Unable to start Yetty Store API:', error.message)
  process.exitCode = 1
})
