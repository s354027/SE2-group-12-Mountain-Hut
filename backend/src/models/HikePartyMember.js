/* class with sequelize */
import { DataTypes } from 'sequelize';

// A person taking part in a registered hike besides the registering hiker
// (MH-23). The list can be partial: only the name is required.
export function defineHikePartyMember(sequelize) {
    return sequelize.define('HikePartyMember', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },

        hikeId: {
            type: DataTypes.INTEGER,
            allowNull: false
        },

        name: {
            type: DataTypes.STRING,
            allowNull: false,
            validate: {
                notEmpty: true
            }
        },

        phone: {
            type: DataTypes.STRING,
            allowNull: true
        },

        notes: {
            type: DataTypes.TEXT,
            allowNull: true
        }
    }, {
        tableName: 'hike_party_members',
        timestamps: true,
        updatedAt: false
    });
}
