import "dotenv/config";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("缺少 DATABASE_URL，请检查后端 .env");
}

const adapter = new PrismaPg({ connectionString }, { schema: "diet" });
const prisma = new PrismaClient({ adapter });
const app = express();

app.get("/api/foods", async (_request, response) => {
  try {
    const foods = await prisma.foods.findMany({
      orderBy: { name: "asc" },
      take: 50,
    });
    response.json(foods);
  } catch (error) {
    console.error("读取食物列表失败", error);
    response.status(500).json({ message: "读取食物列表失败" });
  }
});

app.listen(3000, "127.0.0.1", () => {
  console.log("后端已启动：http://127.0.0.1:3000");
});