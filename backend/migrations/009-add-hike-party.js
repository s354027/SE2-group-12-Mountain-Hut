import { DataTypes } from 'sequelize';

// MH-183 (Register party members, MH-23): optional party size on a hike,
// including the registering hiker, plus the (possibly partial) list of the
// other people taking part in it.
export async function up({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        const options = { transaction };

        await queryInterface.addColumn('hikes', 'partySize', {
            type: DataTypes.INTEGER,
            allowNull: true
        }, options);

        await queryInterface.createTable('hike_party_members', {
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
        }, options);

        await queryInterface.addIndex(
            'hike_party_members', ['hikeId'],
            { name: 'idx_hike_party_members_hike', transaction }
        );
    });
}

export async function down({ context: queryInterface }) {
    const sequelize = queryInterface.sequelize;

    await sequelize.transaction(async transaction => {
        const options = { transaction };

        await queryInterface.dropTable('hike_party_members', options);
        await queryInterface.removeColumn('hikes', 'partySize', options);
    });
}
