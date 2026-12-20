import { DataTypes } from 'sequelize';

// An alert generated when a hiker has not confirmed
// their safe arrival within the expected time.
export function defineHikeAlert(sequelize) {
    return sequelize.define('HikeAlert', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },

        hikeId: {
            type: DataTypes.INTEGER,
            allowNull: false
        },

        // Number of hours overdue represented by the alert.
        level: {
            type: DataTypes.INTEGER,
            allowNull: false,
            validate: {
                isInt: true,
                min: 2,
                max: 6
            }
        }
    }, {
        tableName: 'hike_alerts',
        timestamps: true,
        updatedAt: false,
        indexes: [
            {
                name: 'idx_hike_alerts_hike_level',
                unique: true,
                fields: ['hikeId', 'level']
            }
        ]
    });
}