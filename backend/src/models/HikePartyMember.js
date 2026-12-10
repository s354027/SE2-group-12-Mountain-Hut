/* class with sequelize */
import { DataTypes } from 'sequelize';

// A known person taking part in a registered hike besides the registering
// hiker (MH-23): name, surname and an optional phone number. The list of
// members can be partial.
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

        firstName: {
            type: DataTypes.STRING,
            allowNull: false,
            validate: {
                notEmpty: true
            }
        },

        lastName: {
            type: DataTypes.STRING,
            allowNull: false,
            validate: {
                notEmpty: true
            }
        },

        phone: {
            type: DataTypes.STRING,
            allowNull: true
        }
    }, {
        tableName: 'hike_party_members',
        timestamps: true,
        updatedAt: false
    });
}
