import { DataTypes } from 'sequelize';

// Records an email successfully submitted to the SMTP server.
export function defineHikeEmailDelivery(sequelize) {
    return sequelize.define('HikeEmailDelivery', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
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
            allowNull: false,
            validate: {
                isIn: [[
                    'OVERDUE_2',
                    'OVERDUE_3',
                    'OVERDUE_4',
                    'OVERDUE_5',
                    'OVERDUE_6',
                    'RETURNED'
                ]]
            }
        }
    }, {
        tableName: 'hike_email_deliveries',
        timestamps: true,
        createdAt: 'sentAt',
        updatedAt: false,
        indexes: [
            {
                name: 'idx_hike_email_delivery_unique',
                unique: true,
                fields: ['hikeId', 'wardenId', 'event']
            }
        ]
    });
}