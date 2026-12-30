const { z } = require("zod");

const signupSchema = z.object({
  body: z.object({
    name: z
      .string({ error: "Name is required." })
      .trim()
      .min(2, "Name must be at least 2 characters.")
      .max(80, "Name must be 80 characters or fewer."),
    email: z
      .string({ error: "Email is required." })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address.")
      .max(255, "Email must be 255 characters or fewer."),
    password: z
      .string({ error: "Password is required." })
      .min(6, "Password must be at least 6 characters.")
      .max(128, "Password must be 128 characters or fewer."),
    rememberMe: z.boolean().optional().default(false),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

const loginSchema = z.object({
  body: z.object({
    email: z
      .string({ error: "Email is required." })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address."),
    password: z
      .string({ error: "Password is required." })
      .min(1, "Password is required.")
      .max(128, "Password must be 128 characters or fewer."),
    rememberMe: z.boolean().optional().default(false),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

module.exports = {
  signupSchema,
  loginSchema,
};
