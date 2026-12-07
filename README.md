# Yetty Store Backend

Express API for the Yetty Store React application.

## Run

```powershell
Copy-Item .env.example .env
npm.cmd install
npm.cmd run dev
```

Set `MONGODB_URI` in `.env` to your local MongoDB connection string or MongoDB Atlas URI, and replace `JWT_SECRET` with a long random secret. The API connects to MongoDB before listening on `http://localhost:4000`; it exits with an explicit error if the database connection fails.

Collections are created by Mongoose as needed. The initial Ace Shoppers product catalog is inserted once when each product is first missing. User accounts, carts, orders, and expiring password-reset tokens are persisted in MongoDB.

To import existing data from the old `data/*.json` files, configure `.env` first and run `npm.cmd run migrate:json`. The migration is repeatable and leaves the JSON files untouched.

Password reset requests currently create expiring reset tokens but require an email provider to deliver the reset link.

## Endpoints

- `GET /api/health`
- `GET /api/products`
- `GET /api/products/:id`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/cart`
- `PUT /api/cart/items/:productId`
- `DELETE /api/cart`
- `POST /api/orders`
- `POST /api/orders/track`
