import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth, signToken } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { User, publicUser } from '../models/User.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.email('Enter a valid email').transform((e) => e.toLowerCase()),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100),
});

const loginSchema = z.object({
  email: z.email('Enter a valid email').transform((e) => e.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
});

authRouter.post('/register', async (req, res) => {
  const input = registerSchema.parse(req.body);
  if (await User.exists({ email: input.email })) {
    throw new HttpError(409, 'An account with this email already exists');
  }
  const user = await User.create({
    name: input.name,
    email: input.email,
    passwordHash: await bcrypt.hash(input.password, 10),
  });
  const pub = publicUser(user);
  res.status(201).json({ token: signToken(pub), user: pub });
});

authRouter.post('/login', async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await User.findOne({ email: input.email });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  const pub = publicUser(user);
  res.json({ token: signToken(pub), user: pub });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(currentUser(req).id);
  if (!user) throw new HttpError(401, 'User no longer exists');
  res.json({ user: publicUser(user) });
});
