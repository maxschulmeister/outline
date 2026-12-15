"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "comments",
        "kind",
        {
          type: Sequelize.STRING,
          allowNull: false,
          defaultValue: "comment",
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "comments",
        "agentName",
        { type: Sequelize.STRING, allowNull: true },
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("comments", "agentName", {
        transaction,
      });
      await queryInterface.removeColumn("comments", "kind", { transaction });
    });
  },
};
