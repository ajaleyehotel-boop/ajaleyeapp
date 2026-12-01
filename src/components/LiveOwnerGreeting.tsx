"use client";

import { useEffect, useState } from "react";
import { getGreetingForHour, getHourInTimeZone } from "@/lib/time";

const HOTEL_TIME_ZONE = "Africa/Lagos";

export function LiveOwnerGreeting() {
  const [greeting, setGreeting] = useState("Welcome");

  useEffect(() => {
    function updateGreeting() {
      setGreeting(getGreetingForHour(getHourInTimeZone(new Date(), HOTEL_TIME_ZONE)));
    }
    updateGreeting();
    const timer = window.setInterval(updateGreeting, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return <h1>{greeting}, Owner <span>👋</span></h1>;
}
