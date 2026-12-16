"use client";

import type { ComponentProps } from "react";
import { capitalizePersonName } from "@/lib/person-name";

type Props=Omit<ComponentProps<"input">,"type">&{onNameChange?:(value:string)=>void};

export function PersonNameInput({onBlur,onNameChange,...props}:Props){
  return <input {...props} type="text" autoCapitalize="words" onBlur={event=>{
    const name=capitalizePersonName(event.currentTarget.value);
    if(onNameChange)onNameChange(name);
    else event.currentTarget.value=name;
    onBlur?.(event);
  }}/>;
}
