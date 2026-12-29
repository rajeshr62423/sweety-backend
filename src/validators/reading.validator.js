const { z } = require("zod");
const { env } = require("../config/environment");
const {
  ALLOWED_SLOTS,
  GLUCOSE_MAX,
  GLUCOSE_MIN,
} = require("../config/security");
const {
  isFutureDate,
  isValidCalendarDate,
} = require("../utils/date.utils");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const validDateField = (label = "Date") =>
  z
    .string({ required_error: `${label} is required.` })
    .refine(isValidCalendarDate, {
      message: `${label} must be a valid calendar date in YYYY-MM-DD format.`,
    });

const readingDateField = validDateField("Date").refine(
  (dateStr) => !isFutureDate(dateStr, env.APP_TIMEZONE),
  { message: "Date cannot be in the future." }
);

const slotField = z.enum(ALLOWED_SLOTS, {
  errorMap: () => ({
    message: `Slot must be one of: ${ALLOWED_SLOTS.join(", ")}.`,
  }),
});

const glucoseValueField = z
  .number({
    required_error: "Please enter a glucose value.",
    invalid_type_error: "Value must be a whole number between 40 and 600 mg/dl.",
  })
  .int("Value must be a whole number between 40 and 600 mg/dl.")
  .min(GLUCOSE_MIN, `Value must be between ${GLUCOSE_MIN} and ${GLUCOSE_MAX} mg/dl.`)
  .max(GLUCOSE_MAX, `Value must be between ${GLUCOSE_MIN} and ${GLUCOSE_MAX} mg/dl.`);

const readingIdParamSchema = z.object({
  id: z.string().regex(UUID_REGEX, "Invalid reading ID format."),
});

const createReadingSchema = z.object({
  body: z
    .object({
      date: readingDateField,
      slot: slotField,
      value: glucoseValueField,
    })
    .strict(),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

const updateReadingSchema = z.object({
  body: z
    .object({
      date: readingDateField,
      slot: slotField,
      value: glucoseValueField,
    })
    .strict(),
  query: z.object({}).optional(),
  params: readingIdParamSchema,
});

const getReadingByIdSchema = z.object({
  body: z.object({}).optional(),
  query: z.object({}).optional(),
  params: readingIdParamSchema,
});

const deleteReadingSchema = z.object({
  body: z.object({}).optional(),
  query: z.object({}).optional(),
  params: readingIdParamSchema,
});

const listReadingsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z
    .object({
      // Pagination, sorting, count, and search are normalized with safe defaults
      // by parseQueryParams middleware when missing or invalid.
      page: z.any().optional(),
      limit: z.any().optional(),
      count: z.any().optional(),
      sort: z.any().optional(),
      order: z.any().optional(),
      search: z.any().optional(),
      date: validDateField("date").optional(),
      startDate: validDateField("startDate").optional(),
      endDate: validDateField("endDate").optional(),
      slot: slotField.optional(),
    })
    .refine(
      (query) => {
        if (query.startDate && query.endDate) {
          return query.startDate <= query.endDate;
        }
        return true;
      },
      {
        message: "startDate cannot be after endDate.",
        path: ["startDate"],
      }
    ),
});

const reportDateQuerySchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    date: readingDateField,
    page: z.any().optional(),
    limit: z.any().optional(),
    count: z.any().optional(),
    sort: z.any().optional(),
    order: z.any().optional(),
    search: z.any().optional(),
  }),
});

module.exports = {
  createReadingSchema,
  updateReadingSchema,
  getReadingByIdSchema,
  deleteReadingSchema,
  listReadingsSchema,
  reportDateQuerySchema,
};
