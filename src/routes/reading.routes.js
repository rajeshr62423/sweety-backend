const express = require("express");
const readingController = require("../controllers/reading.controller");
const readingRepository = require("../repositories/reading.repository");
const authenticate = require("../middlewares/authenticate.middleware");
const { authorizeOwnership } = require("../middlewares/authorize.middleware");
const validate = require("../middlewares/validate.middleware");
const { parseQueryParams } = require("../middlewares/queryParams.middleware");
const { readingMutationLimiter } = require("../middlewares/rateLimit.middleware");
const {
  createReadingSchema,
  deleteReadingSchema,
  getReadingByIdSchema,
  listReadingsSchema,
  updateReadingSchema,
} = require("../validators/reading.validator");

const router = express.Router();

// Every reading route requires a valid authenticated JWT
router.use(authenticate);

const verifyReadingOwnership = authorizeOwnership(
  (req) => readingRepository.findOwnerById(req.validated.params.id),
  "Reading"
);

router.get(
  "/",
  validate(listReadingsSchema),
  parseQueryParams({
    allowedSortFields: readingRepository.READING_SORT_FIELDS,
    defaultSort: "date",
    defaultOrder: "DESC",
  }),
  readingController.getReadings
);

router.post(
  "/",
  readingMutationLimiter,
  validate(createReadingSchema),
  readingController.createReading
);

router.get(
  "/:id",
  validate(getReadingByIdSchema),
  verifyReadingOwnership,
  readingController.getReadingById
);

router.put(
  "/:id",
  readingMutationLimiter,
  validate(updateReadingSchema),
  verifyReadingOwnership,
  readingController.updateReading
);

router.delete(
  "/:id",
  readingMutationLimiter,
  validate(deleteReadingSchema),
  verifyReadingOwnership,
  readingController.deleteReading
);

module.exports = router;
