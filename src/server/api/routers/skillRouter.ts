import { TRPCError } from "@trpc/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
} from "~/server/api/trpc";
import { skillCategories, skills, userSkills } from "~/server/db/schema";

const skillSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().optional(),
  categoryId: z.number().int().nullable().optional(),
});

export const skillRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db.select().from(skills).orderBy(asc(skills.name));
  }),

  create: adminProcedure.input(skillSchema).mutation(async ({ ctx, input }) => {
    const [skill] = await ctx.db.insert(skills).values(input).returning();
    if (!skill) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
    return skill;
  }),

  update: adminProcedure
    .input(skillSchema.extend({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const { id, ...data } = input;
      const [skill] = await ctx.db
        .update(skills)
        .set(data)
        .where(eq(skills.id, id))
        .returning();
      if (!skill) throw new TRPCError({ code: "NOT_FOUND" });
      return skill;
    }),

  delete: adminProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.delete(skills).where(eq(skills.id, input.id));
    }),

  listWithCategories: protectedProcedure.query(async ({ ctx }) => {
    const allSkills = await ctx.db
      .select()
      .from(skills)
      .orderBy(asc(skills.name));
    const categories = await ctx.db
      .select()
      .from(skillCategories)
      .orderBy(asc(skillCategories.name));
    return { skills: allSkills, categories };
  }),

  getMySkillProfile: protectedProcedure.query(async ({ ctx }) => {
    const skillRows = await ctx.db
      .select({
        skillId: skills.id,
        skillName: skills.name,
        description: skills.description,
        categoryId: skills.categoryId,
        score: userSkills.score,
        attainedAt: userSkills.attainedAt,
      })
      .from(skills)
      .leftJoin(
        userSkills,
        and(
          eq(userSkills.skillId, skills.id),
          eq(userSkills.userId, ctx.session.user.id),
        ),
      )
      .orderBy(asc(skills.name));
    const categories = await ctx.db
      .select()
      .from(skillCategories)
      .orderBy(asc(skillCategories.name));
    return { skills: skillRows, categories };
  }),
});
