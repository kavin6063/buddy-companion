import { useState } from "react";
import type { Recipe, RecipeDef } from "@shared/types/recipe";
import { useData } from "../services/api";
import { recipes } from "../services/automationClient";
import { RECIPE_TEMPLATES } from "../components/recipes/catalog";
import { RecipeForm } from "../components/recipes/RecipeForm";
import { RecipeList } from "../components/recipes/RecipeList";
import { Button, buttonStyles, cn, I, IconLabel, Muted, Page, PageHead, SectionTitle, Tooltip } from "../components/ui";

// dashed "web" card button that turns solid on hover
const TEMPLATE_CARD =
  "flex flex-col items-start gap-1 border-dashed bg-panel bg-[image:var(--web)] bg-[length:260px] bg-[position:right_-80px_top_-90px] bg-no-repeat px-3.5 py-3 text-left hover:enabled:border-solid hover:enabled:shadow-[3px_3px_0_var(--accent)]";

export function Recipes() {
  const [items] = useData(() => recipes.list());
  const [editing, setEditing] = useState<Recipe | { name: string; def: RecipeDef } | "new" | null>(null);

  return (
    <Page>
      <PageHead title="Recipes">
        {!editing && (
          <Tooltip text="Build an automation from scratch with drag-and-drop blocks">
            <Button variant="primary" onClick={() => setEditing("new")}>
              + New recipe
            </Button>
          </Tooltip>
        )}
      </PageHead>
      <p className="m-0 text-muted [&_b]:text-fg">
        Little automations: <b>when</b> something happens, <b>if</b> it matches, your buddy <b>does</b> something.
      </p>
      {editing ? (
        <RecipeForm key={editing === "new" ? "new" : "id" in editing ? editing.id : editing.name} initial={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} />
      ) : (
        <>
          <SectionTitle>
            <IconLabel icon={I.sparkles}>Start from a template</IconLabel>
          </SectionTitle>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
            {RECIPE_TEMPLATES.map((t) => (
              <button key={t.name} type="button" className={cn(buttonStyles({ variant: "ghost" }), TEMPLATE_CARD)} onClick={() => setEditing(t)}>
                <span className="text-[22px]" aria-hidden>
                  {t.emoji}
                </span>
                <b>{t.name}</b>
                <Muted className="text-xs">{t.description}</Muted>
              </button>
            ))}
          </div>
          <SectionTitle>Your recipes</SectionTitle>
          <RecipeList items={items ?? []} onEdit={setEditing} />
        </>
      )}
    </Page>
  );
}
