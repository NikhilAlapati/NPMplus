import { migrate as logger } from "../logger.js";

const migrateName = "email_notifications";

/**
 * Migrate
 *
 * @see https://knexjs.org/guide/migrations.html#migration-api
 *
 * @param   {Object} knex
 * @returns {Promise}
 */
const up = async (knex) => {
	logger.info(`[${migrateName}] Migrating Up...`);

	// Per user email notification preferences, event keys map to booleans.
	// Missing keys fall back to the defaults defined in internal/email.js
	await knex.schema.table("user", (user) => {
		user.json("npmplus_notifications").nullable();
	});

	// Single row (id 1) SMTP configuration, managed by administrators
	await knex.schema.createTable("npmplus_smtp", (table) => {
		table.integer("id").notNull().unsigned().primary();
		table.boolean("npmplus_enabled").notNull().defaultTo(true);
		table.string("host", 255).notNull().defaultTo("");
		table.integer("port").notNull().unsigned().defaultTo(587);
		table.string("security", 10).notNull().defaultTo("starttls");
		table.string("username", 255).notNull().defaultTo("");
		table.string("password", 1000).notNull().defaultTo("");
		table.string("from_name", 255).notNull().defaultTo("");
		table.string("from_email", 255).notNull().defaultTo("");
		table.boolean("npmplus_allow_untrusted").notNull().defaultTo(false);
	});

	logger.info(`[${migrateName}] user Table altered, npmplus_smtp Table created`);
};

/**
 * Undo Migrate
 *
 * @param   {Object} _knex
 * @returns {Promise}
 */
const down = (_knex) => {
	throw new Error(`[${migrateName}] You can't migrate down this one.`);
};

export { down, up };
