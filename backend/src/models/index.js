// this code links each model with the others
import { defineUser } from './User.js';
import { defineSlot } from './Slot.js';
import { defineDiningTable } from './DiningTable.js';
import { defineBooking } from './Booking.js';
import { defineBookingTable } from './BookingTable.js';
import { defineSlotTable } from './SlotTable.js';
import { defineMenu } from './Menu.js';
import { definePasswordResetToken } from './PasswordResetToken.js';
import { defineHike } from './Hike.js';
import { defineHikePartyMember } from './HikePartyMember.js';
import { defineHikeAlert } from './HikeAlert.js';
import { defineHikeEmailDelivery } from './HikeEmailDelivery.js';

export function initModels(sequelize) {
    const User = defineUser(sequelize);
    const Slot = defineSlot(sequelize);
    const DiningTable = defineDiningTable(sequelize);
    const Booking = defineBooking(sequelize);
    const BookingTable = defineBookingTable(sequelize);
    const SlotTable = defineSlotTable(sequelize);
    const Menu = defineMenu(sequelize);
    const PasswordResetToken = definePasswordResetToken(sequelize);
    const Hike = defineHike(sequelize);
    const HikePartyMember = defineHikePartyMember(sequelize);
    const HikeAlert = defineHikeAlert(sequelize);
    const HikeEmailDelivery = defineHikeEmailDelivery(sequelize);

    // Hiker 1:N Booking
    User.hasMany(Booking, {
        foreignKey: 'hikerId',
        as: 'bookings'
    });

    Booking.belongsTo(User, {
        foreignKey: 'hikerId',
        as: 'hiker'
    });

    // Slot 1:N Booking
    Slot.hasMany(Booking, {
        foreignKey: 'slotId',
        as: 'bookings'
    });

    Booking.belongsTo(Slot, {
        foreignKey: 'slotId',
        as: 'slot'
    });

    // Booking N:M DiningTable
    Booking.belongsToMany(DiningTable, {
        through: BookingTable,
        foreignKey: 'bookingId',
        otherKey: 'tableId',
        as: 'tables'
    });

    DiningTable.belongsToMany(Booking, {
        through: BookingTable,
        foreignKey: 'tableId',
        otherKey: 'bookingId',
        as: 'bookings'
    });

    // Slot N:M DiningTable
    Slot.belongsToMany(DiningTable, {
        through: SlotTable,
        foreignKey: 'slotId',
        otherKey: 'tableId',
        as: 'tables'
    });

    DiningTable.belongsToMany(Slot, {
        through: SlotTable,
        foreignKey: 'tableId',
        otherKey: 'slotId',
        as: 'slots'
    });

    // Slot 1:N Menu
    Slot.hasMany(Menu, {
        foreignKey: 'slotId',
        as: 'menus',
        onDelete: 'CASCADE' // deletion of a slot will cascade to menus
    });

    Menu.belongsTo(Slot, {
        foreignKey: 'slotId',
        as: 'slot',
        onDelete: 'CASCADE' // deletion of a slot will cascade to menus
    });

    // Staff 1:N Menu
    User.hasMany(Menu, {
        foreignKey: 'managerId',
        as: 'managedMenus'
    });

    Menu.belongsTo(User, {
        foreignKey: 'managerId',
        as: 'manager'
    });

    // User 1:N PasswordResetToken (MH-07)
    User.hasMany(PasswordResetToken, {
        foreignKey: 'userId',
        as: 'passwordResetTokens',
        onDelete: 'CASCADE'
    });

    PasswordResetToken.belongsTo(User, {
        foreignKey: 'userId',
        as: 'user'
    });

    // Hiker 1:N Hike (MH-105)
    User.hasMany(Hike, {
        foreignKey: 'hikerId',
        as: 'hikes'
    });

    Hike.belongsTo(User, {
        foreignKey: 'hikerId',
        as: 'hiker'
    });

    // Hike 1:N HikePartyMember
    Hike.hasMany(HikePartyMember, {
        foreignKey: 'hikeId',
        as: 'partyMembers',
        onDelete: 'CASCADE'
    });

    HikePartyMember.belongsTo(Hike, {
        foreignKey: 'hikeId',
        as: 'hike',
        onDelete: 'CASCADE'
    });

    // Hike 1:N HikeAlert (MH-188)
    Hike.hasMany(HikeAlert, {
        foreignKey: 'hikeId',
        as: 'alerts',
        onDelete: 'CASCADE'
    });

    HikeAlert.belongsTo(Hike, {
        foreignKey: 'hikeId',
        as: 'hike',
        onDelete: 'CASCADE'
    });

    return {
        User,
        Slot,
        DiningTable,
        Booking,
        BookingTable,
        SlotTable,
        Menu,
        PasswordResetToken,
        Hike,
        HikePartyMember,
        HikeAlert,
        HikeEmailDelivery
    };
}
