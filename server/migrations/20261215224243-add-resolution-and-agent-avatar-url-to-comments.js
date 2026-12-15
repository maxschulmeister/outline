"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "comments",
        "resolution",
        { type: Sequelize.STRING, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "comments",
        "agentAvatarUrl",
        { type: Sequelize.STRING, allowNull: true },
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("comments", "agentAvatarUrl", {
        transaction,
      });
      await queryInterface.removeColumn("comments", "resolution", {
        transaction,
      });
    });
  },
};
