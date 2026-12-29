const bcrypt = require("bcrypt");
const { withTransaction, closePool } = require("../../config/database");
const { env } = require("../../config/environment");
const { getTodayInTimezone } = require("../../utils/date.utils");

function shiftDate(isoDate, daysDelta) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + daysDelta));
  return dt.toISOString().slice(0, 10);
}

async function seedDatabase() {
  const email = "demo@sweety.test";
  const passwordHash = await bcrypt.hash("Sweety123", env.BCRYPT_SALT_ROUNDS);
  const today = getTodayInTimezone(env.APP_TIMEZONE);

  await withTransaction(async (client) => {
    const userRes = await client.query(
      `
        INSERT INTO users (name, email, password_hash)
        VALUES ($1, $2, $3)
        ON CONFLICT ((LOWER(email)))
        DO UPDATE SET name = EXCLUDED.name
        RETURNING id, name, email
      `,
      ["Demo User", email, passwordHash]
    );

    const user = userRes.rows[0];

    const sampleReadings = [
      { reading_date: today, slot: "MORNING", value: 92 },
      { reading_date: today, slot: "AFTER_BREAKFAST", value: 145 },
      { reading_date: today, slot: "AFTER_LUNCH", value: 128 },
      { reading_date: today, slot: "AFTER_DINNER", value: 156 },
      { reading_date: shiftDate(today, -1), slot: "MORNING", value: 96 },
      { reading_date: shiftDate(today, -1), slot: "AFTER_BREAKFAST", value: 139 },
      { reading_date: shiftDate(today, -2), slot: "MORNING", value: 94 },
      { reading_date: shiftDate(today, -2), slot: "AFTER_LUNCH", value: 134 },
      { reading_date: shiftDate(today, -35), slot: "MORNING", value: 101 },
      { reading_date: shiftDate(today, -35), slot: "AFTER_DINNER", value: 149 },
    ];

    for (const reading of sampleReadings) {
      await client.query(
        `
          INSERT INTO readings (user_id, reading_date, slot, value)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (user_id, reading_date, slot) DO NOTHING
        `,
        [user.id, reading.reading_date, reading.slot, reading.value]
      );
    }

    console.log(`Seeded user ${user.email} and sample readings.`);
  });
}

if (require.main === module) {
  seedDatabase()
    .catch((err) => {
      console.error("Seed failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}

module.exports = { seedDatabase };
