const { withTransaction } = require("../config/database");
const { MAX_READINGS_PER_DAY } = require("../config/security");
const readingRepository = require("../repositories/reading.repository");
const ApiError = require("../utils/ApiError");
const { buildPaginationMeta, parseListQuery } = require("../utils/queryParams.utils");

const SLOT_LABELS = Object.freeze({
  MORNING: "Morning (fasting)",
  AFTER_BREAKFAST: "After breakfast",
  AFTER_LUNCH: "After lunch",
  AFTER_DINNER: "After dinner",
});

function formatSlotLabel(slot) {
  return SLOT_LABELS[slot] || slot;
}

function toReadingDto(row) {
  return {
    id: row.id,
    date: row.date,
    slot: row.slot,
    value: row.value,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const createReading = async (userId, { date, slot, value }) => {
  const created = await withTransaction(async (client) => {
    // Serialize writes for the same (userId, date) inside this transaction
    await readingRepository.acquireDailyLock(client, userId, date);

    const existingSlot = await readingRepository.findByDateAndSlot(
      client,
      userId,
      date,
      slot
    );

    if (existingSlot) {
      const label = formatSlotLabel(slot);
      throw new ApiError(
        409,
        `You already have an ${label} reading for this date.`,
        [
          {
            field: "slot",
            message: `You already have an ${label} reading for this date.`,
          },
        ]
      );
    }

    const dailyCount = await readingRepository.countReadingsForDate(
      client,
      userId,
      date
    );

    if (dailyCount >= MAX_READINGS_PER_DAY) {
      throw new ApiError(
        409,
        `You can add only ${MAX_READINGS_PER_DAY} readings per day.`,
        [
          {
            field: "date",
            message: `You can add only ${MAX_READINGS_PER_DAY} readings per day.`,
          },
        ]
      );
    }

    return readingRepository.createReading(client, {
      userId,
      date,
      slot,
      value,
    });
  });

  return toReadingDto(created);
};

const getReadings = async (userId, query, queryOptions = null) => {
  const opts =
    queryOptions ||
    parseListQuery(query, {
      allowedSortFields: readingRepository.READING_SORT_FIELDS,
      defaultSort: "date",
      defaultOrder: "DESC",
    });

  const { rows, total } = await readingRepository.findReadingsByUser(userId, {
    date: query.date,
    startDate: query.startDate,
    endDate: query.endDate,
    slot: query.slot,
    sort: opts.sort,
    order: opts.order,
    searchPattern: opts.searchPattern,
    limit: opts.limit,
    offset: opts.offset,
  });

  const pagination = buildPaginationMeta({
    totalRecords: total,
    currentPage: opts.page,
    perPage: opts.limit,
    fetchAll: opts.fetchAll,
    maxCountAll: opts.maxCountAll,
  });

  return {
    data: rows.map(toReadingDto),
    pagination,
  };
};

const getReadingById = async (userId, readingId) => {
  const reading = await readingRepository.findByIdForUser(readingId, userId);
  if (!reading) {
    throw new ApiError(404, "Reading not found.");
  }
  return toReadingDto(reading);
};

const updateReading = async (userId, readingId, { date, slot, value }) => {
  const updated = await withTransaction(async (client) => {
    const existing = await readingRepository.findByIdForUser(
      readingId,
      userId,
      client,
      { forUpdate: true }
    );

    if (!existing) {
      throw new ApiError(404, "Reading not found.");
    }

    // Lock both the old and new dates in sorted order to eliminate deadlocks
    // when two concurrent updates move readings between the same pair of dates.
    const lockDates = Array.from(new Set([existing.date, date])).sort();
    for (const lockDate of lockDates) {
      await readingRepository.acquireDailyLock(client, userId, lockDate);
    }

    const duplicateSlot = await readingRepository.findByDateAndSlot(
      client,
      userId,
      date,
      slot,
      readingId
    );

    if (duplicateSlot) {
      const label = formatSlotLabel(slot);
      throw new ApiError(
        409,
        `You already have an ${label} reading for this date.`,
        [
          {
            field: "slot",
            message: `You already have an ${label} reading for this date.`,
          },
        ]
      );
    }

    const countOnTargetDate = await readingRepository.countReadingsForDate(
      client,
      userId,
      date,
      readingId
    );

    if (countOnTargetDate >= MAX_READINGS_PER_DAY) {
      throw new ApiError(
        409,
        `You can add only ${MAX_READINGS_PER_DAY} readings per day.`,
        [
          {
            field: "date",
            message: `You can add only ${MAX_READINGS_PER_DAY} readings per day.`,
          },
        ]
      );
    }

    const result = await readingRepository.updateReading(client, {
      id: readingId,
      userId,
      date,
      slot,
      value,
    });

    if (!result) {
      throw new ApiError(404, "Reading not found.");
    }

    return result;
  });

  return toReadingDto(updated);
};

const deleteReading = async (userId, readingId) => {
  const deleted = await readingRepository.deleteReading(readingId, userId);
  if (!deleted) {
    throw new ApiError(404, "Reading not found.");
  }
  return { id: deleted.id };
};

module.exports = {
  createReading,
  getReadings,
  getReadingById,
  updateReading,
  deleteReading,
};
