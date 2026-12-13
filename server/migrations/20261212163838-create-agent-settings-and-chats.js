"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const columns = {
        id: { type: Sequelize.UUID, primaryKey: true },
        userId: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: "users", key: "id" },
          onDelete: "CASCADE",
        },
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      };

      await queryInterface.createTable(
        "agent_credentials",
        {
          ...columns,
          provider: { type: Sequelize.STRING, allowNull: false },
          model: { type: Sequelize.STRING, allowNull: false },
          apiKey: { type: Sequelize.BLOB, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex(
        "agent_credentials",
        ["userId", "provider"],
        {
          unique: true,
          transaction,
        }
      );

      await queryInterface.createTable(
        "agent_chats",
        {
          ...columns,
          documentId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "documents", key: "id" },
            onDelete: "CASCADE",
          },
          title: { type: Sequelize.BLOB, allowNull: false },
          content: { type: Sequelize.BLOB, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex(
        "agent_chats",
        ["documentId", "userId", "updatedAt"],
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("agent_chats", { transaction });
      await queryInterface.dropTable("agent_credentials", { transaction });
    });
  },
};
