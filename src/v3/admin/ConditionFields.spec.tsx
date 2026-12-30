import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoxPhotosCheck, ConditionFields } from "./ConditionFields";

afterEach(cleanup);

describe("the condition fields", () => {
  it("show what is stored, and say only the field that changed", () => {
    const onChange = vi.fn();
    render(<ConditionFields condition="used" boxCondition="" onChange={onChange} />);
    const condition = screen.getByLabelText<HTMLSelectElement>(/^Condition/);
    const box = screen.getByLabelText<HTMLSelectElement>(/^Box condition/);
    expect(condition.value).toBe("used");
    expect(box.selectedOptions[0].text).toBe("Not said");

    fireEvent.change(box, { target: { value: "sealed" } });
    expect(onChange).toHaveBeenLastCalledWith({ boxCondition: "sealed" });
    fireEvent.change(condition, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ condition: "" });
  });

  it("have the box-photo mark off until staff tick it", () => {
    const onChange = vi.fn();
    render(<BoxPhotosCheck checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText("The photos show the actual box the buyer gets"));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
