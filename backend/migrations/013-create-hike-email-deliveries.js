import { DataTypes } from 'sequelize';

// MH-193: persist successful email deliveries to avoid
// resending notifications and to identify notified wardens.
export async function up({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        await queryInterface.createTable('hike_email_deliveries', {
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
                onDelete: 'CASCADE',
                onUpdate: 'CASCADE'
            },

            wardenId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: {
                    model: 'users',
                    key: 'id'
                },
                onDelete: 'CASCADE',
                onUpdate: 'CASCADE'
            },

            event: {
                type: DataTypes.STRING,
                allowNull: false
            },

            sentAt: {
                type: DataTypes.DATE,
                allowNull: false
            }
        }, { transaction });

        await queryInterface.addIndex(
            'hike_email_deliveries',
            ['hikeId', 'wardenId', 'event'],
            {
                name: 'idx_hike_email_delivery_unique',
                unique: true,
                transaction
            }
        );
    });
}

export async function down({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        await queryInterface.dropTable(
            'hike_email_deliveries',
            { transaction }
        );
    });
}