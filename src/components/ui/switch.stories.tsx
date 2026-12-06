import type { Meta, StoryObj } from "@storybook/nextjs";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";

const meta: Meta<typeof Switch> = {
    title: "UI/Switch",
    component: Switch,
    parameters: { layout: "centered" },
    args: { "aria-label": "Shared" },
    render: (args) => {
        const [checked, setChecked] = useState(args.checked);
        return <Switch {...args} checked={checked} onCheckedChange={setChecked}/>;
    },
};
export default meta;
type Story = StoryObj<typeof Switch>;

export const Off: Story = { args: { checked: false } };
export const On: Story = { args: { checked: true } };
export const Disabled: Story = { args: { checked: true, disabled: true } };
