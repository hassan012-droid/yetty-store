import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import { Cart, Order, PasswordResetToken, Product, User } from './models.js'

const mongoUri = process.env.MONGODB_URI
if (!mongoUri) throw new Error('MONGODB_URI is required. Set it in the backend .env file.')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data')

async function readCollection(name) {
  try {
    return JSON.parse(await fs.readFile(path.join(root, `${name}.json`), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

async function migrate() {
  await mongoose.connect(mongoUri)
  const [users, products, carts, orders, resetTokens] = await Promise.all([
    readCollection('users'),
    readCollection('products'),
    readCollection('carts'),
    readCollection('orders'),
    readCollection('passwordResetTokens'),
  ])
  const userIds = new Map()

  for (const legacyUser of users) {
    let user = await User.findOne({ $or: [{ email: legacyUser.email }, { legacyId: legacyUser.id }] })
    if (!user) {
      user = await User.create({
        legacyId: legacyUser.id,
        fullName: legacyUser.fullName,
        email: legacyUser.email,
        passwordHash: legacyUser.passwordHash,
        referralCode: legacyUser.referralCode || null,
        role: legacyUser.role || 'customer',
        createdAt: legacyUser.createdAt || new Date(),
      })
    } else if (!user.legacyId) {
      user.legacyId = legacyUser.id
      await user.save()
    }
    userIds.set(legacyUser.id, user._id)
  }

  for (const legacyProduct of products) {
    const { id, _id, ...fields } = legacyProduct
    const productId = id || _id
    if (!productId) continue
    await Product.updateOne({ _id: productId }, { $setOnInsert: fields }, { upsert: true })
  }

  for (const legacyCart of carts) {
    const [scope, ...keyParts] = String(legacyCart.key || '').split(':')
    if (!scope || !keyParts.length) continue
    const legacyUserId = scope === 'user' ? keyParts.join(':') : null
    const userId = legacyUserId ? userIds.get(legacyUserId) : null
    const ownerKey = userId ? `user:${userId}` : `session:${keyParts.join(':')}`
    await Cart.updateOne(
      { ownerKey },
      {
        $setOnInsert: {
          ownerKey,
          userId: userId || null,
          items: (legacyCart.items || []).map((item) => ({
            productId: item.productId,
            name: item.name,
            price: Number(item.price),
            quantity: Number(item.quantity),
          })),
          createdAt: legacyCart.createdAt || new Date(),
          updatedAt: legacyCart.updatedAt || new Date(),
        },
      },
      { upsert: true },
    )
  }

  for (const legacyOrder of orders) {
    if (!legacyOrder.orderNumber) continue
    const legacyUserId = legacyOrder.userId
    const orderFields = {
      orderNumber: legacyOrder.orderNumber,
      customer: legacyOrder.customer,
      userId: userIds.get(legacyUserId) || null,
      items: legacyOrder.items || [],
      subtotal: Number(legacyOrder.subtotal || 0),
      status: legacyOrder.status || 'Paid',
      createdAt: legacyOrder.createdAt || new Date(),
      updatedAt: legacyOrder.updatedAt || legacyOrder.createdAt || new Date(),
    }
    await Order.updateOne(
      { orderNumber: legacyOrder.orderNumber },
      { $setOnInsert: orderFields },
      { upsert: true },
    )
  }

  for (const legacyToken of resetTokens) {
    const userId = userIds.get(legacyToken.userId)
    if (!userId || !legacyToken.token || !legacyToken.expiresAt) continue
    const tokenHash = crypto.createHash('sha256').update(legacyToken.token).digest('hex')
    await PasswordResetToken.updateOne(
      { tokenHash },
      {
        $setOnInsert: {
          userId,
          tokenHash,
          expiresAt: new Date(legacyToken.expiresAt),
        },
      },
      { upsert: true },
    )
  }

  console.log(`Migration complete: ${users.length} users, ${products.length} products, ${carts.length} carts, ${orders.length} orders.`)
}

migrate()
  .catch((error) => {
    console.error('JSON to MongoDB migration failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect()
  })
