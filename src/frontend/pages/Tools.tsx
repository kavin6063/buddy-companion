import { SpriteMaker } from "../components/tools/SpriteMaker";
import { Muted, Page, PageHead } from "../components/ui";

export function Tools() {
  return (
    <Page>
      <PageHead title="Tools">
        <Muted className="ml-auto text-xs">Extras for making buddy your own.</Muted>
      </PageHead>
      <SpriteMaker />
    </Page>
  );
}
