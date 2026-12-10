import { DataTypes } from 'sequelize';

// MH-23 (updated clarification): a known party member is described by
// name, surname and an optional phone number. Migration 009 stored a single
// `name` plus `notes`, so the table is rebuilt with `firstName`/`lastName`
// (SQLite cannot alter columns in place). Existing names are split on the
// first space; notes are dropped.

const TABLE = 'hike_party_members';
const TMP_TABLE = 'hike_party_members_new';
const INDEX = 'idx_hike_party_members_hike';

function commonColumns() {
    return {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true,
            allowNull: false
        },
        hikeId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: {
                model: 'hikes',
                key: 'id'
            },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE'
        }
    };
}

// Replaces TABLE with TMP_TABLE (already filled) and restores the index.
async function swapTables(queryInterface, transaction) {
    await queryInterface.dropTable(TABLE, { transaction });
    await queryInterface.renameTable(TMP_TABLE, TABLE, { transaction });
    await queryInterface.addIndex(TABLE, ['hikeId'], { name: INDEX, transaction });
}

export async function up({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        await queryInterface.createTable(TMP_TABLE, {
            ...commonColumns(),
            firstName: {
                type: DataTypes.STRING,
                allowNull: false
            },
            lastName: {
                type: DataTypes.STRING,
                allowNull: false
            },
            phone: {
                type: DataTypes.STRING,
                allowNull: true
            },
            createdAt: {
                type: DataTypes.DATE,
                allowNull: false
            }
        }, { transaction });

        // "Anna Maria Rossi" -> firstName "Anna", lastName "Maria Rossi";
        // a single word becomes the first name with an empty last name.
        await sequelize.query(`
            INSERT INTO ${TMP_TABLE} (id, hikeId, firstName, lastName, phone, createdAt)
            SELECT
                id,
                hikeId,
                CASE WHEN instr(trim(name), ' ') > 0
                    THEN substr(trim(name), 1, instr(trim(name), ' ') - 1)
                    ELSE trim(name)
                END,
                CASE WHEN instr(trim(name), ' ') > 0
                    THEN trim(substr(trim(name), instr(trim(name), ' ') + 1))
                    ELSE ''
                END,
                phone,
                createdAt
            FROM ${TABLE}
        `, { transaction });

        await swapTables(queryInterface, transaction);
    });
}

export async function down({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        await queryInterface.createTable(TMP_TABLE, {
            ...commonColumns(),
            name: {
                type: DataTypes.STRING,
                allowNull: false
            },
            phone: {
                type: DataTypes.STRING,
                allowNull: true
            },
            notes: {
                type: DataTypes.TEXT,
                allowNull: true
            },
            createdAt: {
                type: DataTypes.DATE,
                allowNull: false
            }
        }, { transaction });

        await sequelize.query(`
            INSERT INTO ${TMP_TABLE} (id, hikeId, name, phone, notes, createdAt)
            SELECT id, hikeId, trim(firstName || ' ' || lastName), phone, NULL, createdAt
            FROM ${TABLE}
        `, { transaction });

        await swapTables(queryInterface, transaction);
    });
}
