import { DataTypes, Op } from 'sequelize';

// MH-188 (Identify overdue hikers, MH-24):
// persist alerts generated when a hiker is overdue.
export async function up({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        const options = { transaction };

        await queryInterface.createTable('hike_alerts', {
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
            },

            // Overdue threshold in hours (2 to 6).
            level: {
                type: DataTypes.INTEGER,
                allowNull: false
            },

            createdAt: {
                type: DataTypes.DATE,
                allowNull: false
            }
        }, options);

        // Restrict alerts to the thresholds defined by MH-24.
        await queryInterface.addConstraint('hike_alerts', {
            fields: ['level'],
            type: 'check',
            name: 'chk_hike_alerts_level',
            where: {
                level: {
                    [Op.in]: [2, 3, 4, 5, 6]
                }
            },
            transaction
        });

        // Prevent duplicate alerts for the same hike and threshold.
        await queryInterface.addIndex(
            'hike_alerts',
            ['hikeId', 'level'],
            {
                name: 'idx_hike_alerts_hike_level',
                unique: true,
                transaction
            }
        );
    });
}

export async function down({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        await queryInterface.dropTable('hike_alerts', {
            transaction
        });
    });
}