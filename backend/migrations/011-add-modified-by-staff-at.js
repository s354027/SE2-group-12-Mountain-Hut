import { DataTypes } from 'sequelize';

// MH-198: tracks when a booking was last changed by staff (as opposed to
// by the hiker themselves), so the "updated" notification email can tell
// the hiker who made the change.
export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(
    'bookings',
    'modifiedByStaffAt',
    {
      type: DataTypes.DATE,
      allowNull: true
    }
  );
}

export async function down({ context: queryInterface }) {
  await queryInterface.removeColumn(
    'bookings',
    'modifiedByStaffAt'
  );
}
