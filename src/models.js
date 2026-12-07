import mongoose from 'mongoose'

const { Schema, model } = mongoose

const userSchema = new Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  legacyId: { type: String, unique: true, sparse: true },
  passwordHash: { type: String, required: true },
  referralCode: { type: String, default: null },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
}, { timestamps: true })

const productSchema = new Schema({
  _id: { type: String },
  name: { type: String, required: true },
  category: { type: String, required: true, index: true },
  price: { type: Number, required: true, min: 0 },
  oldPrice: { type: Number, default: null },
  stock: { type: Number, default: 0, min: 0 },
  badge: { type: String, default: '' },
}, { timestamps: true })

const cartItemSchema = new Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1, max: 99 },
}, { _id: false })

const cartSchema = new Schema({
  ownerKey: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  items: { type: [cartItemSchema], default: [] },
}, { timestamps: true })

const orderItemSchema = new Schema({
  productId: { type: String, required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true },
  quantity: { type: Number, required: true },
}, { _id: false })

const orderSchema = new Schema({
  orderNumber: { type: String, required: true, unique: true, index: true },
  customer: {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, required: true },
  },
  userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  items: { type: [orderItemSchema], required: true },
  subtotal: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'], default: 'Paid' },
}, { timestamps: true })

const passwordResetTokenSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true })

export const User = model('User', userSchema)
export const Product = model('Product', productSchema)
export const Cart = model('Cart', cartSchema)
export const Order = model('Order', orderSchema)
export const PasswordResetToken = model('PasswordResetToken', passwordResetTokenSchema)
