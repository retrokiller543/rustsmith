import type { RenderElement } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { Elements } from '../view/shared'
import { fitTexts, ROOM, sizeOf } from '../workbench/room'
import { drawingPane } from './drawing-kit'
import { undrawnSize } from './workbench-kit'

/** How many characters the engine draws in a pane. */
const LIMIT = 100_000
const BAR = '0: send'
const ADDRESS = 'https://a.example/12345'
const ROW = '| a | +01:00 |\n'
const TABLE = `| zone | offset |\n|---|---|\n${ROW.repeat(4_000)}`
const LIST = '- a\n'.repeat(10_000)

/** A table drawn as prismantis draws one: a box with a key for each row and each cell, so that the keys are more than half of the texts. */
function keyedTable({ Box, Text }: Elements, text: string): RenderElement {
  return (
    <Box flexDirection="column">
      {text.split('\n').map((row, at) => (
        <Box key={`row-${at}`}>
          {row.split('|').map((cell, column) => (
            <Box key={`cell-${at}-${column}`}>
              <Text>{cell}</Text>
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  )
}

/** One element of each kind the Workbench or prismantis draws in a terminal, with what is easy to miss in its count. */
const KINDS: Record<string, (elements: Elements) => RenderElement> = {
  'a text with a key and an emoji': ({ Text }) => <Text key="not counted">{'zone 😀'}</Text>,
  'boxes with keys': elements => keyedTable(elements, ROW.repeat(20)),
  'a button with a key and children': ({ Button, Text }) => (
    <Button key="not counted" label="Keep" onPress={() => undefined}>
      <Text>Keep it</Text>
    </Button>
  ),
  'a link with a label': ({ Link }) => <Link href={ADDRESS} label="a label that is longer than its address" />,
  'a link with children': ({ Link }) => <Link href={ADDRESS}>a text that is longer than its address</Link>,
  'a link to an address that is encoded': ({ Link }) => <Link href="https://a.example/é€😀" />,
  'Markdown with a table': ({ Markdown }) => <Markdown key="not counted" text={TABLE.slice(0, 500)} />,
  'code with a path': ({ Code }) => <Code source={'const a = 1\nconst b = 2'} path="src/not-counted.ts" format="source" startLine={1} />,
  'a field': ({ Input }) => <Input key="not counted" label="Answer" placeholder="Type it" submitLabel="Keep" onSubmit={() => undefined} />,
  'a bar with a figure': ({ Progress }) => <Progress label="Answered" value={1} max={3} valueText="1/3" />,
  'a bar without an end': ({ Progress }) => <Progress label="Reading" />,
}

for (const [kind, build] of Object.entries(KINDS)) {
  test(`the room ${kind} takes is what the engine counts`, async ($, on) => {
    let size = 0
    const ui = await drawingPane($, on).draw(100, elements => {
      const element = build(elements)

      size = sizeOf(element)

      return (
        <elements.Box>
          {element}
          <elements.Text>{'x'.repeat(LIMIT)}</elements.Text>
        </elements.Box>
      )
    })

    expect(size).toBeGreaterThan(0)
    expect(size).toBe(await undrawnSize(ui))
    await ui.unmount()
  })
}

/** A list drawn as prismantis draws one: a mark and a text of its own for each item, so that it has many nodes and few characters. */
function markedList({ Box, Text }: Elements, text: string): RenderElement {
  return (
    <Box flexDirection="column">
      {text.split('\n').map(line => (
        <Box>
          <Text>{line.slice(0, 2)}</Text>
          <Text>{line.slice(2)}</Text>
        </Box>
      ))}
    </Box>
  )
}

for (const { name, text, draw, part } of [
  { name: 'a table with a key for each cell', text: TABLE, draw: keyedTable, part: /\+01:00/ },
  { name: 'a list with more nodes than a pane may have', text: LIST, draw: markedList, part: /^- $/ },
]) {
  test(`${name} is cut until the engine draws all of it and what follows it`, async ($, on) => {
    const ui = await drawingPane($, on).draw(100, async elements => {
      const { Box, Text } = elements
      const redraw = async (start: string) => draw(elements, start)
      const long = { id: 'long', text, drawn: await redraw(text), redraw, cut: (drawn: RenderElement | undefined) => drawn ?? <Text>left out</Text> }
      const { texts } = await fitTexts([long], ROOM)

      return (
        <Box>
          {texts.get('long')}
          <Text>{'x'.repeat(LIMIT - ROOM - BAR.length)}</Text>
          <Text>{BAR}</Text>
        </Box>
      )
    })

    expect(await undrawnSize(ui)).toBe(0)
    expect(await ui.find({ type: 'Text', text: BAR })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: part })).toBeDefined()
    await ui.unmount()
  })
}
