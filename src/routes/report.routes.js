const express = require("express");
const reportController = require("../controllers/report.controller");
const { READING_SORT_FIELDS } = require("../repositories/reading.repository");
const authenticate = require("../middlewares/authenticate.middleware");
const validate = require("../middlewares/validate.middleware");
const { parseQueryParams } = require("../middlewares/queryParams.middleware");
const { reportDateQuerySchema } = require("../validators/reading.validator");

const router = express.Router();

// Every report route requires authentication and enforces req.user.id isolation
router.use(authenticate);

router.get(
  "/daily",
  validate(reportDateQuerySchema),
  parseQueryParams({
    allowedSortFields: READING_SORT_FIELDS,
    defaultSort: "slot",
    defaultOrder: "ASC",
  }),
  reportController.getDailyReport
);

router.get(
  "/month-to-date",
  validate(reportDateQuerySchema),
  reportController.getMonthToDateReport
);

router.get(
  "/monthly",
  validate(reportDateQuerySchema),
  reportController.getPreviousMonthReport
);

module.exports = router;
