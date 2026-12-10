import { dataChanged, memories, useData } from "../../services/api";
import { Card, CardTitle, ConfirmButton, EmptyState, HelpTip, I, Icon, IconButton, IconLabel, List, ListItem, Row, SECTION_ICONS, Tag } from "../ui";

/** Facts buddy remembers from chat, each removable, plus clearing the chat history. */
export function MemoryViewer() {
  const [facts, reload] = useData(() => memories.listMemories(100));
  return (
    <Card id="set-memory">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-memory"]}>What your buddy remembers</IconLabel> <HelpTip text="Facts buddy picked up from chat. Remove anything that's wrong or that you'd rather it forgot." />
      </CardTitle>
      {!facts?.length && (
        <EmptyState anim="hang_curious" title="Nothing remembered yet">
          Chat a bit, or say “remember that I prefer mornings”.
        </EmptyState>
      )}
      <List>
        {facts?.map((f) => (
          <ListItem key={f.id} compact>
            <Tag className="px-2 py-px text-[11px]">{f.kind}</Tag>
            <span className="min-w-0 flex-1">{f.content}</span>
            <IconButton tip="Forget this" onClick={() => void memories.deleteMemory(f.id).then(reload)}>
              <Icon as={I.close} />
            </IconButton>
          </ListItem>
        ))}
      </List>
      <Row>
        <ConfirmButton tip="Clear chat history (memories above are kept)" label={<IconLabel icon={I.clear}>Clear chat history</IconLabel>} confirmLabel="Clear it?" onConfirm={() => void memories.clearChat().then(dataChanged)} />
      </Row>
    </Card>
  );
}
